import { useState, type FormEvent } from 'react';
import { Loader2, Pencil, Plus, Trash2, Upload } from 'lucide-react';
import type { Go } from '../App';
import type { Entry, LibrarySection, SectionKind } from '../lib/types';
import { useWorkspace } from '../lib/workspace';
import { KINDS, cleanFields, newEntry, newId, plural, subtitle } from '../lib/sections';
import { deleteEntry, deleteSection, moveById, saveEntry, updateSection, usedBy } from '../lib/resume';
import { PageHeader } from '../components/common';
import Modal, { Confirm } from '../components/Modal';
import Sortable from '../components/Sortable';
import EntryForm from '../components/EntryForm';
import ProfileForm from '../components/ProfileForm';

type Dialog =
  | { kind: 'entry'; section: LibrarySection; entry: Entry; isNew: boolean }
  | { kind: 'delete-entry'; section: LibrarySection; entry: Entry }
  | { kind: 'section'; section: LibrarySection | null }
  | { kind: 'delete-section'; section: LibrarySection };

export default function LibraryView({ go }: { go: Go }) {
  const { workspace, updateLibrary, commit } = useWorkspace();
  const { library } = workspace;
  const [selected, setSelected] = useState('profile');
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const section = library.sections.find((s) => s.id === selected);
  const add = (target: LibrarySection) =>
    setDialog({ kind: 'entry', section: target, entry: newEntry(), isNew: true });
  return (
    <div className="page">
      <PageHeader title="Resume Library" subtitle="Everything you could put on a resume. Editing here updates every resume that uses it.">
        <button onClick={() => go({ name: 'import' })}>
          <Upload size={15} /> Import resumes
        </button>
      </PageHeader>
      <div className="library">
        <nav className="section-nav" aria-label="Library sections">
          <button className={!section ? 'active' : ''} onClick={() => setSelected('profile')}>
            Contact and summary
          </button>
          <Sortable
            items={library.sections}
            idOf={(s) => s.id}
            nameOf={(s) => s.title}
            onMove={(id, target) => updateLibrary((l) => ({ ...l, sections: moveById(l.sections, id, target) }))}
          >
            {(s, handle) => (
              <div className="section-link">
                {handle}
                <button className={s.id === section?.id ? 'active' : ''} onClick={() => setSelected(s.id)}>
                  <span>{s.title}</span>
                  <small>{s.entries.length}</small>
                </button>
              </div>
            )}
          </Sortable>
          <button className="subtle" onClick={() => setDialog({ kind: 'section', section: null })}>
            <Plus size={14} /> Add section
          </button>
        </nav>

        {!section ? (
          <section className="card">
            <h2>Contact and summary</h2>
            <ProfileForm
              value={library.profile}
              onChange={(profile) => updateLibrary((l) => ({ ...l, profile }))}
            />
          </section>
        ) : (
          <section className="card">
            <div className="card-heading">
              <h2>{section.title}</h2>
              <button className="icon-button" aria-label={`Rename ${section.title}`} onClick={() => setDialog({ kind: 'section', section })}>
                <Pencil size={14} />
              </button>
              <button className="icon-button" aria-label={`Delete ${section.title}`} onClick={() => setDialog({ kind: 'delete-section', section })}>
                <Trash2 size={14} />
              </button>
              <button className="primary" onClick={() => add(section)}>
                <Plus size={15} /> Add {KINDS[section.kind].noun}
              </button>
            </div>
            {section.entries.length === 0 && (
              <p className="muted">
                Nothing here yet. Add your first {KINDS[section.kind].noun}, or import a resume to fill this in.
              </p>
            )}
            <Sortable
              className="entry-list"
              items={section.entries}
              idOf={(e) => e.id}
              nameOf={(e) => e.title}
              onMove={(id, target) =>
                updateLibrary((l) => updateSection(l, section.id, (s) => ({ ...s, entries: moveById(s.entries, id, target) })))
              }
            >
              {(entry, handle) => (
                <article className="entry-row">
                  {handle}
                  <button className="entry-main" onClick={() => setDialog({ kind: 'entry', section, entry, isNew: false })}>
                    <strong>{entry.title}</strong>
                    <small>{subtitle(section.kind, entry)}</small>
                    {entry.bullets.length > 0 && <small>{plural(entry.bullets.length, 'bullet')}</small>}
                  </button>
                  <button className="icon-button" aria-label={`Edit ${entry.title}`} onClick={() => setDialog({ kind: 'entry', section, entry, isNew: false })}>
                    <Pencil size={14} />
                  </button>
                  <button className="icon-button" aria-label={`Delete ${entry.title}`} onClick={() => setDialog({ kind: 'delete-entry', section, entry })}>
                    <Trash2 size={14} />
                  </button>
                </article>
              )}
            </Sortable>
          </section>
        )}
      </div>

      {dialog?.kind === 'entry' && (
        <EntryDialog
          {...dialog}
          onClose={close}
          onSave={(entry) => commit((w) => ({ ...w, library: saveEntry(w.library, dialog.section.id, entry) }))}
        />
      )}
      {dialog?.kind === 'section' && (
        <SectionDialog
          section={dialog.section}
          onClose={close}
          onSave={async (kind, title) => {
            const id = dialog.section?.id ?? newId();
            await commit((w) => ({
              ...w,
              library: dialog.section
                ? updateSection(w.library, id, (s) => ({ ...s, title }))
                : { ...w.library, sections: [...w.library.sections, { id, kind, title, entries: [] }] },
            }));
            setSelected(id);
          }}
        />
      )}
      {dialog?.kind === 'delete-entry' && (
        <Confirm
          title={`Delete ${dialog.entry.title}?`}
          action="Delete"
          danger
          onClose={close}
          onConfirm={() => commit((w) => deleteEntry(w, dialog.section.id, dialog.entry.id), { backup: true })}
        >
          <Usage names={usedBy(workspace, dialog.entry.id)} noun="This entry" />
        </Confirm>
      )}
      {dialog?.kind === 'delete-section' && (
        <Confirm
          title={`Delete ${dialog.section.title}?`}
          action="Delete section"
          danger
          onClose={close}
          onConfirm={async () => {
            await commit((w) => deleteSection(w, dialog.section.id), { backup: true });
            setSelected('profile');
          }}
        >
          {dialog.section.entries.length > 0 && (
            <p>This also deletes its {plural(dialog.section.entries.length, 'entry')} from the library.</p>
          )}
          <Usage names={usedBy(workspace, dialog.section.id)} noun="This section" />
        </Confirm>
      )}
    </div>
  );
}

const Usage = ({ names, noun }: { names: string[]; noun: string }) =>
  names.length ? (
    <p>
      {noun} appears on {names.join(', ')}. {names.length === 1 ? 'That resume keeps its' : 'Those resumes keep their'} own copy.
    </p>
  ) : (
    <p>{noun} is not shown on any resume.</p>
  );

function EntryDialog({
  section,
  entry,
  isNew,
  onSave,
  onClose,
}: {
  section: LibrarySection;
  entry: Entry;
  isNew: boolean;
  onSave: (entry: Entry) => Promise<void>;
  onClose: () => void;
}) {
  const [fields, setFields] = useState<Entry>(entry);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!fields.title.trim()) return;
    setBusy(true);
    try {
      await onSave({ id: entry.id, ...cleanFields(fields) });
      onClose();
    } catch (e) {
      setError(String(e));
      setBusy(false);
    }
  };
  const noun = KINDS[section.kind].noun;
  return (
    <Modal title={isNew ? `Add ${noun}` : `Edit ${noun}`} subtitle={section.title} onClose={onClose} locked={busy} guarded={fields !== entry} wide>
      <form onSubmit={submit}>
        <div className="modal-body">
          <EntryForm kind={section.kind} value={fields} onChange={(value) => setFields({ ...value, id: entry.id })} />
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="primary" disabled={busy || !fields.title.trim()}>
            {busy && <Loader2 size={14} className="spin" />} Save {noun}
          </button>
        </div>
      </form>
    </Modal>
  );
}

function SectionDialog({
  section,
  onSave,
  onClose,
}: {
  section: LibrarySection | null;
  onSave: (kind: SectionKind, title: string) => Promise<void>;
  onClose: () => void;
}) {
  const [kind, setKind] = useState<SectionKind>(section?.kind ?? 'custom');
  const [title, setTitle] = useState(section?.title ?? '');
  const [error, setError] = useState('');
  return (
    <Modal title={section ? 'Rename section' : 'Add section'} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await onSave(kind, title.trim());
            onClose();
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        <div className="modal-body">
          <label>
            Section title
            <input value={title} maxLength={100} placeholder="Awards" onChange={(e) => setTitle(e.target.value)} />
          </label>
          {!section && (
            <label>
              Type
              <select value={kind} onChange={(e) => setKind(e.target.value as SectionKind)}>
                {(Object.keys(KINDS) as SectionKind[]).reverse().map((k) => (
                  <option key={k} value={k}>{KINDS[k].label}</option>
                ))}
              </select>
            </label>
          )}
          <p className="field-help">The title appears as a heading on your resumes. The type decides which fields its entries have.</p>
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!title.trim()}>{section ? 'Rename' : 'Add section'}</button>
        </div>
      </form>
    </Modal>
  );
}
