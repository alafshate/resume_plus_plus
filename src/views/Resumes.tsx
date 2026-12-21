import { useState } from 'react';
import { Copy, FileText, Pencil, Plus, Trash2 } from 'lucide-react';
import type { Go } from '../App';
import type { Library, Resume } from '../lib/types';
import { useWorkspace } from '../lib/workspace';
import { useLayout } from '../lib/measure';
import { pageFit } from '../lib/layout';
import { createResume, duplicateResume, uniqueName } from '../lib/resume';
import { Empty, FitBadge, PageHeader, timeAgo } from '../components/common';
import Modal, { Confirm } from '../components/Modal';
import ResumePages from '../components/ResumePages';

type Dialog = { kind: 'new' } | { kind: 'rename' | 'delete'; resume: Resume };

export default function Resumes({ go }: { go: Go }) {
  const { workspace, commit } = useWorkspace();
  const { library, resumes, settings } = workspace;
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const close = () => setDialog(null);
  const names = resumes.map((r) => r.name);
  const sorted = [...resumes].sort((a, b) => b.updatedAt - a.updatedAt);
  const add = async (resume: Resume, open: boolean) => {
    await commit((w) => ({ ...w, resumes: [...w.resumes, resume] }));
    if (open) go({ name: 'builder', id: resume.id });
  };
  const create = (
    <button className="primary" onClick={() => setDialog({ kind: 'new' })}>
      <Plus size={15} /> New resume
    </button>
  );
  return (
    <div className="page">
      <PageHeader title="My Resumes" subtitle="Each resume chooses what to show from your library.">
        {resumes.length > 0 && create}
      </PageHeader>
      {resumes.length === 0 ? (
        <Empty icon={<FileText size={26} />} title="Build your first resume" action={create}>
          Start with everything in your library, or pick entries one at a time.
        </Empty>
      ) : (
        <div className="resume-grid">
          {sorted.map((resume) => (
            <ResumeCard
              key={resume.id}
              resume={resume}
              library={library}
              onOpen={() => go({ name: 'builder', id: resume.id })}
              onDuplicate={() => add(duplicateResume(resume, uniqueName(`${resume.name} copy`, names)), false)}
              onRename={() => setDialog({ kind: 'rename', resume })}
              onDelete={() => setDialog({ kind: 'delete', resume })}
            />
          ))}
        </div>
      )}
      {dialog?.kind === 'new' && (
        <NameDialog
          title="New resume"
          action="Create resume"
          initial=""
          choices
          onClose={close}
          onSave={(name, all) => add(createResume(name, library, settings.defaultStyle, all), true)}
        />
      )}
      {dialog?.kind === 'rename' && (
        <NameDialog
          title="Rename resume"
          action="Rename"
          initial={dialog.resume.name}
          onClose={close}
          onSave={(name) =>
            commit((w) => ({
              ...w,
              resumes: w.resumes.map((r) => (r.id === dialog.resume.id ? { ...r, name } : r)),
            }))
          }
        />
      )}
      {dialog?.kind === 'delete' && (
        <Confirm
          title={`Delete ${dialog.resume.name}?`}
          action="Delete resume"
          danger
          onClose={close}
          onConfirm={() => commit((w) => removeResume(w, dialog.resume.id), { backup: true })}
        >
          <p>Your library is not affected. Edits made only on this resume are deleted with it.</p>
        </Confirm>
      )}
    </div>
  );
}

const removeResume = (w: ReturnType<typeof useWorkspace>['workspace'], id: string) => ({
  ...w,
  resumes: w.resumes.filter((r) => r.id !== id),
  sessions: w.sessions.map((s) => ({
    ...s,
    // Proposals describe changes to a base resume, so they go with it.
    ...(s.resumeId === id ? { resumeId: null, proposals: [], basis: null } : {}),
    resultResumeId: s.resultResumeId === id ? null : s.resultResumeId,
  })),
});

function ResumeCard({
  resume,
  library,
  onOpen,
  onDuplicate,
  onRename,
  onDelete,
}: {
  resume: Resume;
  library: Library;
  onOpen: () => void;
  onDuplicate: () => void;
  onRename: () => void;
  onDelete: () => void;
}) {
  const layout = useLayout(resume, library);
  return (
    <article className="resume-card">
      <button className="resume-thumb" aria-label={`Open ${resume.name}`} onClick={onOpen}>
        <ResumePages layout={layout} style={resume.style} firstOnly />
      </button>
      <div className="resume-card-info">
        <h2>{resume.name}</h2>
        <small className="muted">Edited {timeAgo(resume.updatedAt)}</small>
        <FitBadge fit={pageFit(layout)} />
        <div className="row-actions">
          <button className="icon-button" aria-label={`Rename ${resume.name}`} title="Rename" onClick={onRename}><Pencil size={14} /></button>
          <button className="icon-button" aria-label={`Duplicate ${resume.name}`} title="Duplicate" onClick={onDuplicate}><Copy size={14} /></button>
          <button className="icon-button" aria-label={`Delete ${resume.name}`} title="Delete" onClick={onDelete}><Trash2 size={14} /></button>
        </div>
      </div>
    </article>
  );
}

function NameDialog({
  title,
  action,
  initial,
  choices = false,
  onSave,
  onClose,
}: {
  title: string;
  action: string;
  initial: string;
  choices?: boolean;
  onSave: (name: string, all: boolean) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initial);
  const [all, setAll] = useState(true);
  const [error, setError] = useState('');
  return (
    <Modal title={title} onClose={onClose}>
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            await onSave(name.trim(), all);
            onClose();
          } catch (e) {
            setError(String(e));
          }
        }}
      >
        <div className="modal-body">
          <label>
            Name
            <input value={name} maxLength={120} placeholder="Frontend roles" onChange={(e) => setName(e.target.value)} />
          </label>
          {choices && (
            <fieldset className="choices">
              <legend>Start with</legend>
              <label>
                <input type="radio" name="start" checked={all} onChange={() => setAll(true)} /> Everything in my library
              </label>
              <label>
                <input type="radio" name="start" checked={!all} onChange={() => setAll(false)} /> A blank resume
              </label>
            </fieldset>
          )}
        </div>
        {error && <p className="form-error" role="alert">{error}</p>}
        <div className="modal-actions">
          <button type="button" onClick={onClose}>Cancel</button>
          <button type="submit" className="primary" disabled={!name.trim()}>{action}</button>
        </div>
      </form>
    </Modal>
  );
}
