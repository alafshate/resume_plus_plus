import { useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { ArrowLeft, ArrowRight, Check, FileText, Loader2, Pencil, Upload, X } from 'lucide-react';
import { invoke } from '@tauri-apps/api/core';
import type { Go } from '../App';
import type { DocumentLine, Profile, SectionKind } from '../lib/types';
import { useWorkspace } from '../lib/workspace';
import { KINDS, fieldsOf, newId, plural, subtitle } from '../lib/sections';
import { mergeFields } from '../lib/duplicates';
import {
  PROFILE_LABELS,
  applyImport,
  conflictTarget,
  overwrites,
  planImport,
  toDrafts,
  type Conflict,
  type Draft,
  type ImportPlan,
  type ProfileChoices,
  type Resolution,
} from '../lib/importPlan';
import { readPdf } from '../lib/pdf';
import { plannedAi, services } from '../services/registry';
import { EntryView, Notice, PageHeader, Unavailable } from '../components/common';
import Modal from '../components/Modal';
import EntryForm from '../components/EntryForm';

interface ImportFile {
  id: string;
  name: string;
  status: 'reading' | 'ready' | 'failed';
  detail: string;
  profile: Profile | null;
}
type Step = 'files' | 'review' | 'resolve' | 'done';
export interface ImportState {
  step: Step;
  files: ImportFile[];
  drafts: Draft[];
  resolutions: Record<string, Resolution>;
  choices: ProfileChoices;
  /** Profile fields the user has decided, including keeping the existing value. */
  decided: string[];
  summary: string;
}
export const emptyImport: ImportState = {
  step: 'files',
  files: [],
  drafts: [],
  resolutions: {},
  choices: {},
  decided: [],
  summary: '',
};
const STEPS: { id: Step; label: string }[] = [
  { id: 'files', label: 'Add files' },
  { id: 'review', label: 'Check entries' },
  { id: 'resolve', label: 'Resolve duplicates' },
];
const MAX_SIZE = 20 * 1024 * 1024;

async function readLines(file: File): Promise<DocumentLine[]> {
  if (file.size > MAX_SIZE) throw new Error('Files larger than 20 MB cannot be imported.');
  const data = new Uint8Array(await file.arrayBuffer());
  if (/\.pdf$/i.test(file.name)) return readPdf(data);
  if (/\.docx$/i.test(file.name)) return invoke<DocumentLine[]>('read_docx', data);
  throw new Error('Only PDF and Word (.docx) files can be imported.');
}

export default function ImportView({
  go,
  state,
  setState,
}: {
  go: Go;
  state: ImportState;
  setState: Dispatch<SetStateAction<ImportState>>;
}) {
  const { workspace, commit } = useWorkspace();
  const { library } = workspace;
  const input = useRef<HTMLInputElement>(null);
  const [hovering, setHovering] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState('');
  const { step, files, drafts, resolutions, choices, decided } = state;
  const plan = useMemo(
    () =>
      planImport(
        library,
        drafts,
        files.flatMap((f) => (f.profile ? [{ source: f.name, profile: f.profile }] : [])),
      ),
    [library, drafts, files],
  );
  const patch = (changes: Partial<ImportState>) => setState((s) => ({ ...s, ...changes }));

  const addFiles = (list: FileList | null) => {
    for (const file of Array.from(list ?? [])) {
      const id = newId();
      const update = (changes: Partial<ImportFile>, added: Draft[] = []) =>
        setState((s) =>
          // Ignore a file that was removed while it was being read.
          s.files.some((f) => f.id === id)
            ? {
                ...s,
                files: s.files.map((f) => (f.id === id ? { ...f, ...changes } : f)),
                drafts: [...s.drafts, ...added],
              }
            : s,
        );
      setState((s) => ({
        ...s,
        files: [...s.files, { id, name: file.name, status: 'reading', detail: '', profile: null }],
      }));
      readLines(file)
        .then((lines) => services.extractor.extract(lines))
        .then((extracted) => {
          const found = toDrafts(file.name, extracted).map((d) => ({ ...d, id: `${id}:${d.id}` }));
          update(
            {
              status: 'ready',
              profile: extracted.profile,
              detail: found.length
                ? `Found ${plural(found.length, 'entry')}`
                : 'No sections recognized. Only contact details, if any, can be imported.',
            },
            found,
          );
        })
        .catch((e) => update({ status: 'failed', detail: e instanceof Error ? e.message : String(e) }));
    }
  };
  const removeFile = (id: string) =>
    setState((s) => ({
      ...s,
      files: s.files.filter((f) => f.id !== id),
      drafts: s.drafts.filter((d) => !d.id.startsWith(`${id}:`)),
    }));

  const reading = files.some((f) => f.status === 'reading');
  const ready = files.some((f) => f.status === 'ready');
  const toDecide =
    plan.conflicts.filter((c) => !resolutions[c.id]).length +
    plan.profile.conflicts.filter((c) => !decided.includes(c.field)).length;
  const replaced = overwrites(plan, resolutions, choices);
  const changes =
    plan.additions.length +
    plan.skills.length +
    plan.profile.links.length +
    Object.keys(plan.profile.fills).length +
    Object.keys(choices).length +
    plan.conflicts.filter((c) => resolutions[c.id] && resolutions[c.id].action !== 'existing').length;
  const finish = async () => {
    setError('');
    try {
      const added =
        plan.additions.length + plan.conflicts.filter((c) => resolutions[c.id]?.action === 'both').length;
      const summary = [
        `Added ${plural(added, 'entry')}`,
        plan.skills.length ? `extended ${plural(plan.skills.length, 'skill group')}` : '',
        replaced.length ? `updated ${plural(replaced.length, 'existing item')}` : '',
        plan.unchanged.length ? `skipped ${plural(plan.unchanged.length, 'duplicate')}` : '',
      ].filter(Boolean).join(', ');
      await commit((w) => ({ ...w, library: applyImport(w.library, plan, resolutions, choices) }), { backup: true });
      setConfirming(false);
      setState({ ...emptyImport, step: 'done', summary: `${summary}.` });
    } catch (e) {
      setError(String(e));
    }
  };

  if (step === 'done')
    return (
      <div className="page">
        <PageHeader title="Import complete" subtitle={state.summary} />
        <section className="card">
          <p>Your previous library was backed up first. Look over the new entries, then use them on a resume.</p>
          <div className="button-row">
            <button className="primary" onClick={() => { setState(emptyImport); go({ name: 'library' }); }}>Open library</button>
            <button onClick={() => setState(emptyImport)}>Import more</button>
          </div>
        </section>
      </div>
    );

  return (
    <div className="page">
      <PageHeader title="Import resumes" subtitle="Bring entries from resumes you already have into your library.">
        <button onClick={() => go({ name: 'library' })}><ArrowLeft size={15} /> Library</button>
      </PageHeader>
      <ol className="stepper">
        {STEPS.map(({ id, label }, index) => (
          <li key={id} aria-current={id === step ? 'step' : undefined} className={STEPS.findIndex((s) => s.id === step) > index ? 'done' : ''}>
            {index + 1}. {label}
          </li>
        ))}
      </ol>

      {step === 'files' && (
        <>
          <div
            className={`drop-zone ${hovering ? 'hovering' : ''}`}
            onDragOver={(e) => { e.preventDefault(); setHovering(true); }}
            onDragLeave={() => setHovering(false)}
            onDrop={(e) => { e.preventDefault(); setHovering(false); addFiles(e.dataTransfer.files); }}
          >
            <Upload size={24} />
            <p><strong>Drop PDF or Word files here</strong></p>
            <button className="primary" onClick={() => input.current?.click()}>Choose files</button>
            <input
              ref={input}
              type="file"
              accept=".pdf,.docx"
              multiple
              hidden
              onChange={(e) => { addFiles(e.target.files); e.target.value = ''; }}
            />
          </div>
          {files.length > 0 && (
            <ul className="file-list">
              {files.map((file) => (
                <li key={file.id} className={file.status}>
                  {file.status === 'reading' ? <Loader2 size={16} className="spin" /> : <FileText size={16} />}
                  <span>
                    <strong>{file.name}</strong>
                    <small>{file.status === 'reading' ? 'Reading…' : file.detail}</small>
                  </span>
                  <button className="icon-button" aria-label={`Remove ${file.name}`} onClick={() => removeFile(file.id)}><X size={15} /></button>
                </li>
              ))}
            </ul>
          )}
          <p className="field-help">
            Files are read on this computer by fixed rules that recognize common headings, dates, and contact details.
            {' '}{plannedAi[3].name} for unusual layouts: <Unavailable service={plannedAi[3]} />
          </p>
          <Footer>
            <button className="primary" disabled={reading || !ready} onClick={() => patch({ step: 'review' })}>
              Check entries <ArrowRight size={15} />
            </button>
          </Footer>
        </>
      )}

      {step === 'review' && (
        <>
          <Review drafts={drafts} setDrafts={(change) => setState((s) => ({ ...s, drafts: change(s.drafts), resolutions: {} }))} />
          <Footer>
            <button onClick={() => patch({ step: 'files' })}>Back</button>
            <button className="primary" onClick={() => patch({ step: 'resolve' })}>
              Find duplicates <ArrowRight size={15} />
            </button>
          </Footer>
        </>
      )}

      {step === 'resolve' && (
        <>
          <PlanSummary plan={plan} />
          {plan.profile.conflicts.length > 0 && (
            <section className="card">
              <h2>Contact details differ</h2>
              {plan.profile.conflicts.map(({ field, existing, options }) => (
                <fieldset key={field} className="choices">
                  <legend>{PROFILE_LABELS[field]}</legend>
                  <label>
                    <input
                      type="radio"
                      name={field}
                      checked={decided.includes(field) && choices[field] === undefined}
                      onChange={() => {
                        const { [field]: _, ...rest } = choices;
                        patch({ choices: rest, decided: [...new Set([...decided, field])] });
                      }}
                    />
                    <span>{existing} <small className="muted">Keep existing</small></span>
                  </label>
                  {options.map((option) => (
                    <label key={option.value}>
                      <input
                        type="radio"
                        name={field}
                        checked={choices[field] === option.value}
                        onChange={() => patch({ choices: { ...choices, [field]: option.value }, decided: [...new Set([...decided, field])] })}
                      />
                      <span>{option.value} <small className="muted">From {option.source}</small></span>
                    </label>
                  ))}
                </fieldset>
              ))}
            </section>
          )}
          {plan.conflicts.length > 0 && (
            <div className="card-heading bare">
              <h2>{plural(plan.conflicts.length, 'possible duplicate')}</h2>
              {toDecide > 0 && (
                <button
                  onClick={() =>
                    patch({
                      resolutions: {
                        ...Object.fromEntries(plan.conflicts.map((c) => [c.id, { action: 'existing' as const }])),
                        ...resolutions,
                      },
                      decided: plan.profile.conflicts.map((c) => c.field),
                    })
                  }
                >
                  Keep existing for the {toDecide} undecided
                </button>
              )}
            </div>
          )}
          {plan.conflicts.map((conflict, index) => (
            <ConflictCard
              key={conflict.id}
              conflict={conflict}
              existing={conflictTarget(library, plan, resolutions, index)!}
              resolution={resolutions[conflict.id]}
              onResolve={(resolution) => {
                const next = { ...resolutions, [conflict.id]: resolution };
                // Later merges of the same entry were based on the old result.
                for (const later of plan.conflicts.slice(index + 1))
                  if (later.targetId === conflict.targetId && next[later.id]?.action === 'merge') delete next[later.id];
                patch({ resolutions: next });
              }}
            />
          ))}
          <Footer>
            <button onClick={() => patch({ step: 'review' })}>Back</button>
            {toDecide > 0 && <span className="muted">{plural(toDecide, 'decision')} left</span>}
            <button className="primary" disabled={toDecide > 0 || !changes} onClick={() => setConfirming(true)}>
              {changes ? 'Review and import' : 'Nothing new to import'}
            </button>
          </Footer>
        </>
      )}

      {confirming && (
        <Modal title={replaced.length ? 'Overwrite existing content?' : 'Add to library?'} onClose={() => setConfirming(false)}>
          <div className="modal-body">
            {plan.additions.length > 0 && <p>{plural(plan.additions.length, 'new entry')} will be added.</p>}
            {replaced.length > 0 ? (
              <>
                <p>These existing items will change, along with resumes that use them:</p>
                <ul>{replaced.map((title, i) => <li key={i}><strong>{title}</strong></li>)}</ul>
              </>
            ) : (
              <p>No existing content will be replaced.</p>
            )}
            <p className="field-help">A backup of your current library is saved first.</p>
          </div>
          {error && <p className="form-error" role="alert">{error}</p>}
          <div className="modal-actions">
            <button onClick={() => setConfirming(false)}>Cancel</button>
            <button className="primary" onClick={() => void finish()}>{replaced.length ? 'Overwrite and import' : 'Import'}</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

const Footer = ({ children }: { children: React.ReactNode }) => <div className="step-footer">{children}</div>;

function PlanSummary({ plan }: { plan: ImportPlan }) {
  const { additions, skills, unchanged, conflicts, profile } = plan;
  const fills = [...(Object.keys(profile.fills) as (keyof typeof PROFILE_LABELS)[]).map((f) => PROFILE_LABELS[f]), ...(profile.links.length ? [plural(profile.links.length, 'link')] : [])];
  return (
    <section className="card">
      <h2>What will be imported</h2>
      <ul className="summary-list">
        <li>
          <strong>{plural(additions.length, 'new entry')}</strong>
          {additions.length > 0 && <small>{additions.map((a) => a.fields.title).join(', ')}</small>}
        </li>
        {skills.map((group, i) => (
          <li key={i}><strong>New skills for {group.title}</strong><small>{group.skills.join(', ')}</small></li>
        ))}
        {fills.length > 0 && <li><strong>Missing contact details</strong><small>{fills.join(', ')}</small></li>}
        {unchanged.length > 0 && (
          <li><strong>{plural(unchanged.length, 'entry')} already in your library</strong><small>{unchanged.map((d) => d.fields.title).join(', ')}</small></li>
        )}
      </ul>
      {!conflicts.length && !profile.conflicts.length && <Notice tone="success">No conflicts with your library.</Notice>}
    </section>
  );
}

function Review({ drafts, setDrafts }: { drafts: Draft[]; setDrafts: (change: (drafts: Draft[]) => Draft[]) => void }) {
  const [editing, setEditing] = useState<string | null>(null);
  const update = (id: string, changes: Partial<Draft>) =>
    setDrafts((list) => list.map((d) => (d.id === id ? { ...d, ...changes } : d)));
  if (!drafts.length) return <Notice tone="warning">No entries were found. You can still import contact details.</Notice>;
  const sources = [...new Set(drafts.map((d) => d.source))];
  return (
    <>
      <p className="muted">Clear anything you do not want, and correct text that was read wrongly.</p>
      {sources.map((source) => (
        <section className="card" key={source}>
          <h2>{source}</h2>
          <div className="entry-list">
            {drafts.filter((d) => d.source === source).map((draft) => (
              <article key={draft.id} className={`item-editor ${draft.selected ? '' : 'off'}`}>
                <div className="item-editor-head">
                  <input
                    type="checkbox"
                    aria-label={`Import ${draft.fields.title}`}
                    checked={draft.selected}
                    onChange={(e) => update(draft.id, { selected: e.target.checked })}
                  />
                  <button className="entry-main" aria-expanded={editing === draft.id} onClick={() => setEditing(editing === draft.id ? null : draft.id)}>
                    <strong>{draft.fields.title}</strong>
                    <small>{subtitle(draft.kind, draft.fields)}</small>
                  </button>
                  <span className="badge muted">{draft.kind === 'custom' ? draft.sectionTitle : KINDS[draft.kind].label}</span>
                  <Pencil size={14} className="muted" aria-hidden="true" />
                </div>
                {editing === draft.id && (
                  <div className="item-editor-body">
                    <label>
                      Section
                      <select
                        value={draft.kind}
                        onChange={(e) => update(draft.id, { kind: e.target.value as SectionKind })}
                      >
                        {(Object.keys(KINDS) as SectionKind[]).map((kind) => (
                          <option key={kind} value={kind}>{kind === 'custom' ? `Custom: ${draft.sectionTitle}` : KINDS[kind].label}</option>
                        ))}
                      </select>
                    </label>
                    <EntryForm
                      kind={draft.kind}
                      value={draft.fields}
                      // An entry needs a title, so one without it is not imported.
                      onChange={(fields) => update(draft.id, { fields, selected: !!fields.title.trim() })}
                    />
                  </div>
                )}
              </article>
            ))}
          </div>
        </section>
      ))}
    </>
  );
}

const ACTIONS: { action: Resolution['action']; label: string }[] = [
  { action: 'existing', label: 'Keep existing' },
  { action: 'imported', label: 'Use imported' },
  { action: 'both', label: 'Keep both' },
  { action: 'merge', label: 'Merge manually' },
];
function ConflictCard({
  conflict,
  existing,
  resolution,
  onResolve,
}: {
  conflict: Conflict;
  existing: ReturnType<typeof fieldsOf>;
  resolution: Resolution | undefined;
  onResolve: (resolution: Resolution) => void;
}) {
  const { draft, targetSource } = conflict;
  const imported = draft.fields;
  return (
    <section className={`card conflict ${resolution ? 'decided' : ''}`} aria-label={`Possible duplicate: ${imported.title}`}>
      <div className="compare">
        <div>
          <h3>{targetSource ? `From ${targetSource}` : 'In your library'}</h3>
          <EntryView kind={draft.kind} fields={existing} other={imported} side="old" />
        </div>
        <div>
          <h3>From {draft.source}</h3>
          <EntryView kind={draft.kind} fields={imported} other={existing} />
        </div>
      </div>
      <div className="segmented" role="group" aria-label="Resolution">
        {ACTIONS.map(({ action, label }) => (
          <button
            key={action}
            aria-pressed={resolution?.action === action}
            onClick={() =>
              onResolve(action === 'merge' ? { action, fields: mergeFields(fieldsOf(existing), imported) } : { action })
            }
          >
            {resolution?.action === action && <Check size={13} />} {label}
          </button>
        ))}
      </div>
      {resolution?.action === 'merge' && (
        <div className="merge-editor">
          <h3>Merged version</h3>
          <EntryForm
            kind={draft.kind}
            value={resolution.fields}
            onChange={(fields) => onResolve({ action: 'merge', fields: fields.title.trim() ? fields : { ...fields, title: existing.title } })}
          />
        </div>
      )}
    </section>
  );
}
