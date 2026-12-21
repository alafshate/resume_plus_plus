import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ChevronDown, ChevronRight, Download, Loader2, Pencil } from 'lucide-react';
import type { Go } from '../App';
import type { Fields, Profile, Resume, ResumeItem, ResumeSection } from '../lib/types';
import { useWorkspace } from '../lib/workspace';
import { useLayout } from '../lib/measure';
import { pageFit } from '../lib/layout';
import { cleanFields, subtitle } from '../lib/sections';
import {
  allEntries,
  editItem,
  itemFields,
  moveById,
  saveEntry,
  sectionTitle,
  updateItem,
  updateResumeSection,
  withLibrary,
} from '../lib/resume';
import { FitBadge, LockButton, Notice } from '../components/common';
import { Confirm } from '../components/Modal';
import Sortable from '../components/Sortable';
import EntryForm from '../components/EntryForm';
import ProfileForm from '../components/ProfileForm';
import StyleControls from '../components/StyleControls';
import ResumePages, { usePdfExport } from '../components/ResumePages';

type Tab = 'content' | 'header' | 'design';
const TABS: { id: Tab; label: string }[] = [
  { id: 'content', label: 'Content' },
  { id: 'header', label: 'Header' },
  { id: 'design', label: 'Design' },
];

export default function Builder({ resume: stored, go }: { resume: Resume; go: Go }) {
  const { workspace, updateResume, update, commit } = useWorkspace();
  const { library } = workspace;
  const resume = useMemo(() => withLibrary(stored, library), [stored, library]);
  const entries = useMemo(() => allEntries(library), [library]);
  const layout = useLayout(resume, library);
  const fit = pageFit(layout);
  const [tab, setTab] = useState<Tab>('content');
  const [pane, setPane] = useState<'edit' | 'preview'>('edit');
  const [open, setOpen] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [dialog, setDialog] = useState<'export' | { section: ResumeSection; item: ResumeItem } | null>(null);
  const [message, setMessage] = useState<{ tone: 'success' | 'error'; text: string } | null>(null);
  const { exportPdf, printLayer, exporting } = usePdfExport();

  // Changes start from the current resume plus any new library content.
  const change = useCallback(
    (edit: (resume: Resume) => Resume) => updateResume(stored.id, (r) => edit(withLibrary(r, library))),
    [updateResume, stored.id, library],
  );
  const runExport = async () => {
    setMessage(null);
    try {
      const path = await exportPdf(resume, library);
      if (path) setMessage({ tone: 'success', text: `Saved to ${path}` });
    } catch (e) {
      setMessage({ tone: 'error', text: String(e) });
    }
  };
  const select = (sectionId: string, itemId: string | null) => {
    setTab('content');
    setPane('edit');
    setCollapsed((old) => new Set([...old].filter((id) => id !== sectionId)));
    if (itemId) setOpen(itemId);
    requestAnimationFrame(() =>
      document
        .querySelector(`[data-editor="${CSS.escape(itemId ?? sectionId)}"]`)
        ?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }),
    );
  };

  return (
    <div className="builder" data-pane={pane}>
      <header className="builder-bar">
        <button className="icon-button" aria-label="Back to My Resumes" onClick={() => go({ name: 'resumes' })}>
          <ArrowLeft size={17} />
        </button>
        <NameInput
          value={stored.name}
          label="Resume name"
          maxLength={120}
          onChange={(name) => updateResume(stored.id, (r) => ({ ...r, name }))}
        />
        <FitBadge fit={fit} />
        <div className="segmented pane-switch" role="group" aria-label="Show">
          <button aria-pressed={pane === 'edit'} onClick={() => setPane('edit')}>Edit</button>
          <button aria-pressed={pane === 'preview'} onClick={() => setPane('preview')}>Preview</button>
        </div>
        <button
          className="primary"
          disabled={exporting || !layout.pages[0].blocks.length}
          onClick={() => (fit.status === 'over' ? setDialog('export') : void runExport())}
        >
          {exporting ? <Loader2 size={15} className="spin" /> : <Download size={15} />} Export PDF
        </button>
      </header>
      {message && <Notice tone={message.tone} onDismiss={() => setMessage(null)}>{message.text}</Notice>}

      <div className="builder-body">
        <section className="editor-pane" aria-label="Resume editor">
          <div className="tabs" role="tablist">
            {TABS.map(({ id, label }) => (
              <button key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}</button>
            ))}
          </div>
          {tab === 'content' && (
            <Sortable
              className="section-list"
              items={resume.sections}
              idOf={(s) => s.id}
              nameOf={(s) => sectionTitle(s, library)}
              onMove={(id, target) => change((r) => ({ ...r, sections: moveById(r.sections, id, target) }))}
            >
              {(section, handle) => {
                const title = sectionTitle(section, library);
                const isOpen = !collapsed.has(section.id);
                const count = section.items.filter((i) => i.included).length;
                return (
                  <section className={`section-editor ${section.included ? '' : 'off'}`} data-editor={section.id}>
                    <div className="section-editor-head">
                      {handle}
                      <input
                        type="checkbox"
                        aria-label={`Include ${title}`}
                        checked={section.included}
                        onChange={(e) =>
                          change((r) => updateResumeSection(r, section.id, (s) => ({ ...s, included: e.target.checked })))
                        }
                      />
                      <SectionName
                        section={section}
                        title={title}
                        onRename={(next) => change((r) => updateResumeSection(r, section.id, (s) => ({ ...s, title: next })))}
                      />
                      <small className="muted">{count} of {section.items.length}</small>
                      <LockButton
                        locked={section.locked}
                        name={title}
                        onToggle={() => change((r) => updateResumeSection(r, section.id, (s) => ({ ...s, locked: !s.locked })))}
                      />
                      <button
                        className="icon-button"
                        aria-expanded={isOpen}
                        aria-label={`${isOpen ? 'Collapse' : 'Expand'} ${title}`}
                        onClick={() =>
                          setCollapsed((old) => {
                            const next = new Set(old);
                            if (!next.delete(section.id)) next.add(section.id);
                            return next;
                          })
                        }
                      >
                        {isOpen ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
                      </button>
                    </div>
                    {isOpen && section.items.length === 0 && (
                      <p className="muted section-empty">
                        No entries in the library yet.{' '}
                        <button className="link" onClick={() => go({ name: 'library' })}>Open library</button>
                      </p>
                    )}
                    {isOpen && (
                      <Sortable
                        items={section.items}
                        idOf={(i) => i.id}
                        nameOf={(i) => itemFields(i, entries)?.title ?? 'entry'}
                        onMove={(id, target) =>
                          change((r) => updateResumeSection(r, section.id, (s) => ({ ...s, items: moveById(s.items, id, target) })))
                        }
                      >
                        {(item, itemHandle) => (
                          <ItemEditor
                            section={section}
                            item={item}
                            fields={itemFields(item, entries)!}
                            handle={itemHandle}
                            open={open === item.id}
                            onOpen={() => setOpen(open === item.id ? null : item.id)}
                            onChange={(edit) => change((r) => updateItem(r, section.id, item.id, edit))}
                            onEdit={(next) => change((r) => updateItem(r, section.id, item.id, (i) => editItem(i, entries, next)))}
                            onPublish={() => setDialog({ section, item })}
                            onRemove={() =>
                              change((r) => {
                                const next = updateResumeSection(r, section.id, (s) => ({ ...s, items: s.items.filter((i) => i.id !== item.id) }));
                                return { ...next, sections: next.sections.filter((s) => !s.detached || s.items.length) };
                              })
                            }
                          />
                        )}
                      </Sortable>
                    )}
                  </section>
                );
              }}
            </Sortable>
          )}
          {tab === 'header' && (
            <div className="pane-body">
              <p className="field-help">Changes here apply to this resume only. Clear a field to leave it off.</p>
              <ProfileForm
                value={{ ...library.profile, ...resume.profile }}
                onChange={(next) =>
                  change((r) => ({
                    ...r,
                    profile: Object.fromEntries(
                      (Object.keys(next) as (keyof Profile)[])
                        .filter((key) => JSON.stringify(next[key]) !== JSON.stringify(library.profile[key]))
                        .map((key) => [key, next[key]]),
                    ),
                  }))
                }
                note={(field) =>
                  field in resume.profile && (
                    <p className="field-help">
                      Edited here ·{' '}
                      <button
                        type="button"
                        className="link"
                        onClick={() =>
                          change((r) => {
                            const { [field]: _, ...profile } = r.profile;
                            return { ...r, profile };
                          })
                        }
                      >
                        Use library version
                      </button>
                    </p>
                  )
                }
              />
            </div>
          )}
          {tab === 'design' && (
            <div className="pane-body">
              <StyleControls value={resume.style} onChange={(style) => change((r) => ({ ...r, style }))} />
              <button
                onClick={() => {
                  update((w) => ({ ...w, settings: { ...w.settings, defaultStyle: resume.style } }));
                  setMessage({ tone: 'success', text: 'New resumes will start with this design.' });
                }}
              >
                Use for new resumes
              </button>
            </div>
          )}
        </section>
        <section className="preview-pane" aria-label="Preview">
          <FitMeter fraction={1 - layout.free / (layout.contentHeight * layout.limit)} fit={fit} />
          <ResumePages layout={layout} style={resume.style} onSelect={select} />
        </section>
      </div>

      {dialog === 'export' && (
        <Confirm title="Export anyway?" action={`Export ${fit.pages} pages`} onClose={() => setDialog(null)} onConfirm={runExport}>
          <p>
            This resume is {fit.pages} pages long, past its limit of {fit.limit}. You can remove content, adjust the
            design, or export all {fit.pages} pages.
          </p>
        </Confirm>
      )}
      {dialog && dialog !== 'export' && (
        <Confirm
          title="Update the library?"
          action="Update library"
          onClose={() => setDialog(null)}
          onConfirm={() =>
            commit(
              (w) => {
                const fields = cleanFields(itemFields(dialog.item, allEntries(w.library))!);
                return {
                  ...w,
                  library: saveEntry(w.library, dialog.section.id, { id: dialog.item.id, ...fields }),
                  resumes: w.resumes.map((r) =>
                    r.id === stored.id ? updateItem(r, dialog.section.id, dialog.item.id, (i) => ({ ...i, overrides: {} })) : r,
                  ),
                };
              },
              { backup: true },
            )
          }
        >
          <p>
            This replaces the library version of {itemFields(dialog.item, entries)?.title} with this resume's version.
            Other resumes that use the entry will change too.
          </p>
        </Confirm>
      )}
      {printLayer}
    </div>
  );
}

function FitMeter({ fraction, fit }: { fraction: number; fit: ReturnType<typeof pageFit> }) {
  const over = fit.status === 'over';
  return (
    <div className={`fit-meter ${over ? 'over' : ''}`}>
      <div className="fit-track" aria-hidden="true">
        <span style={{ width: `${Math.round(Math.min(1, fraction) * 100)}%` }} />
      </div>
      {over ? (
        <p role="status">
          <strong>Too long by about {fit.lines} {fit.lines === 1 ? 'line' : 'lines'}.</strong> Remove content or tighten the design to fit{' '}
          {fit.limit === 1 ? 'one page' : `${fit.limit} pages`}.
        </p>
      ) : (
        <p role="status">{fit.lines ? `Room for about ${fit.lines} more ${fit.lines === 1 ? 'line' : 'lines'}` : 'The page is full'}</p>
      )}
    </div>
  );
}

/** Commits only non-empty names, because every resume needs one. */
function NameInput({ value, label, maxLength, onChange }: { value: string; label: string; maxLength: number; onChange: (value: string) => void }) {
  const [text, setText] = useState(value);
  useEffect(() => setText(value), [value]);
  return (
    <input
      className="name-input"
      aria-label={label}
      value={text}
      maxLength={maxLength}
      onChange={(e) => {
        setText(e.target.value);
        if (e.target.value.trim()) onChange(e.target.value);
      }}
      onBlur={() => setText(value)}
    />
  );
}

function SectionName({ section, title, onRename }: { section: ResumeSection; title: string; onRename: (title: string | null) => void }) {
  const [editing, setEditing] = useState(false);
  const cancelled = useRef(false);
  if (!editing)
    return (
      <h2>
        {title}
        <button
          className="icon-button"
          aria-label={`Rename ${title} on this resume`}
          onClick={() => {
            cancelled.current = false;
            setEditing(true);
          }}
        >
          <Pencil size={12} />
        </button>
      </h2>
    );
  return (
    <input
      autoFocus
      aria-label="Section title on this resume"
      defaultValue={title}
      maxLength={100}
      onBlur={(e) => {
        const next = e.target.value.trim();
        // An empty title returns to the library's title.
        if (!cancelled.current && next !== title) {
          if (next) onRename(next);
          else if (!section.detached) onRename(null);
        }
        setEditing(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') cancelled.current = true;
        if (e.key === 'Enter' || e.key === 'Escape') e.currentTarget.blur();
      }}
    />
  );
}

function ItemEditor({
  section,
  item,
  fields,
  handle,
  open,
  onOpen,
  onChange,
  onEdit,
  onPublish,
  onRemove,
}: {
  section: ResumeSection;
  item: ResumeItem;
  fields: Fields;
  handle: React.ReactNode;
  open: boolean;
  onOpen: () => void;
  onChange: (edit: (item: ResumeItem) => ResumeItem) => void;
  onEdit: (fields: Fields) => void;
  onPublish: () => void;
  onRemove: () => void;
}) {
  // Holds text that cannot be stored yet, such as a title being retyped.
  const [invalid, setInvalid] = useState<Fields | null>(null);
  const edited = !item.detached && Object.keys(item.overrides).length > 0;
  return (
    <article className={`item-editor ${item.included ? '' : 'off'}`} data-editor={item.id}>
      <div className="item-editor-head">
        {handle}
        <input
          type="checkbox"
          aria-label={`Include ${fields.title}`}
          checked={item.included}
          onChange={(e) => onChange((i) => ({ ...i, included: e.target.checked }))}
        />
        <button className="entry-main" aria-expanded={open} onClick={onOpen}>
          <strong>{fields.title}</strong>
          <small>{subtitle(section.kind, fields)}</small>
        </button>
        {edited && <span className="badge info">Edited here</span>}
        {item.detached && <span className="badge muted" title="The library entry was deleted; this resume kept a copy.">Only on this resume</span>}
        <LockButton locked={item.locked} name={fields.title} onToggle={() => onChange((i) => ({ ...i, locked: !i.locked }))} />
      </div>
      {open && (
        <div
          className="item-editor-body"
          onBlur={(e) => {
            if (e.currentTarget.contains(e.relatedTarget)) return;
            setInvalid(null);
            const clean = cleanFields(fields);
            if (JSON.stringify(clean) !== JSON.stringify({ ...fields })) onEdit(clean);
          }}
        >
          <EntryForm
            kind={section.kind}
            value={invalid ?? fields}
            onChange={(next) => {
              if (!next.title.trim()) return setInvalid(next);
              setInvalid(null);
              onEdit(next);
            }}
          />
          <div className="item-editor-foot">
            <small className="muted">Edits apply to this resume only.</small>
            {edited && (
              <>
                <button onClick={() => onChange((i) => ({ ...i, overrides: {} }))}>Use library version</button>
                <button onClick={onPublish}>Update library…</button>
              </>
            )}
            {item.detached && <button onClick={onRemove}>Remove from resume</button>}
          </div>
        </div>
      )}
    </article>
  );
}
