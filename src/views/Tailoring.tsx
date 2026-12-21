import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ArrowRight, Check, Loader2, Pencil, Plus, Sparkles, Target, Trash2, X } from 'lucide-react';
import type { Go } from '../App';
import type { Decision, Fields, Proposal, Resume, TailoringSession } from '../lib/types';
import type { Ranking } from '../services/contracts';
import { useWorkspace } from '../lib/workspace';
import { fitOf } from '../lib/measure';
import { changedFields, fieldsOf, newId, plural, subtitle } from '../lib/sections';
import {
  allEntries,
  duplicateResume,
  itemFields,
  sectionTitle,
  uniqueName,
  updateItem,
  updateResumeSection,
  withLibrary,
} from '../lib/resume';
import { applyProposals } from '../lib/proposals';
import { unsupportedClaims } from '../lib/facts';
import { services } from '../services/registry';
import { candidatesOf, coverage, factSources, fingerprint, proposeChanges } from '../services/tailoring';
import { Empty, EntryView, FitBadge, LockButton, Notice, PageHeader, Unavailable, timeAgo } from '../components/common';
import { Confirm } from '../components/Modal';
import EntryForm from '../components/EntryForm';

export default function Tailoring({ id, go }: { id?: string; go: Go }) {
  const { workspace, commit } = useWorkspace();
  const { resumes, sessions } = workspace;
  const [deleting, setDeleting] = useState<TailoringSession | null>(null);
  const session = sessions.find((s) => s.id === id);
  if (session) return <Session session={session} go={go} />;
  const create = async () => {
    const now = Date.now();
    const added: TailoringSession = {
      id: newId(),
      title: 'New posting',
      company: '',
      description: '',
      resumeId: [...resumes].sort((a, b) => b.updatedAt - a.updatedAt)[0].id,
      basis: null,
      proposals: [],
      resultResumeId: null,
      createdAt: now,
      updatedAt: now,
    };
    await commit((w) => ({ ...w, sessions: [...w.sessions, added] }));
    go({ name: 'tailoring', id: added.id });
  };
  const button = (
    <button className="primary" onClick={() => void create()}>
      <Plus size={15} /> New job posting
    </button>
  );
  return (
    <div className="page">
      <PageHeader title="Job Tailoring" subtitle="Compare a posting with your library, then decide what changes.">
        {resumes.length > 0 && sessions.length > 0 && button}
      </PageHeader>
      {resumes.length === 0 ? (
        <Empty
          icon={<Target size={26} />}
          title="Create a resume first"
          action={<button className="primary" onClick={() => go({ name: 'resumes' })}>Go to My Resumes</button>}
        >
          Tailoring starts from one of your resumes and leaves the original unchanged.
        </Empty>
      ) : sessions.length === 0 ? (
        <Empty icon={<Target size={26} />} title="Tailor a resume to a job" action={button}>
          Paste a posting to see which of your entries match it and what to show within your page limit.
        </Empty>
      ) : (
        <ul className="link-list card">
          {[...sessions].sort((a, b) => b.updatedAt - a.updatedAt).map((s) => (
            <li key={s.id}>
              <button onClick={() => go({ name: 'tailoring', id: s.id })}>
                <Target size={16} />
                <span>
                  <strong>{s.title}</strong>
                  <small>{[s.company, `Edited ${timeAgo(s.updatedAt)}`].filter(Boolean).join(' · ')}</small>
                </span>
                {s.resultResumeId && <span className="badge success">Resume created</span>}
              </button>
              <button className="icon-button" aria-label={`Delete ${s.title}`} onClick={() => setDeleting(s)}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
      )}
      {deleting && (
        <Confirm
          title={`Delete ${deleting.title}?`}
          action="Delete posting"
          danger
          onClose={() => setDeleting(null)}
          onConfirm={() => commit((w) => ({ ...w, sessions: w.sessions.filter((s) => s.id !== deleting.id) }))}
        >
          <p>The posting and your review decisions are deleted. Resumes created from it are kept.</p>
        </Confirm>
      )}
    </div>
  );
}

const STEPS = ['Job posting', 'Lock content', 'Review changes'] as const;

function Session({ session, go }: { session: TailoringSession; go: Go }) {
  const { workspace, update, updateResume, commit } = useWorkspace();
  const { library, resumes } = workspace;
  const base = resumes.find((r) => r.id === session.resumeId);
  const resume = useMemo(() => base && withLibrary(base, library), [base, library]);
  const [step, setStep] = useState(session.basis ? 2 : 0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const change = useCallback(
    (edit: (session: TailoringSession) => TailoringSession) =>
      update((w) => ({
        ...w,
        sessions: w.sessions.map((s) => (s.id === session.id ? { ...edit(s), updatedAt: Date.now() } : s)),
      })),
    [update, session.id],
  );
  const job = useMemo(
    () => ({ title: session.title, description: session.description }),
    [session.title, session.description],
  );
  const analyze = async () => {
    if (!resume) return;
    setBusy(true);
    setError('');
    try {
      const proposals = await proposeChanges(services, job, resume, library, (r) => fitOf(r, library));
      change((s) => ({ ...s, proposals, basis: fingerprint(job, resume, library) }));
      setStep(2);
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };
  const current = useMemo(() => resume && fingerprint(job, resume, library), [job, resume, library]);
  const complete = !!session.title.trim() && session.description.trim().length >= 40 && !!resume;

  return (
    <div className="page">
      <PageHeader title={session.title} subtitle={session.company}>
        <button onClick={() => go({ name: 'tailoring' })}><ArrowLeft size={15} /> All postings</button>
      </PageHeader>
      <ol className="stepper">
        {STEPS.map((label, index) => (
          <li key={label} aria-current={index === step ? 'step' : undefined} className={index < step ? 'done' : ''}>
            <button disabled={index > 0 && (!complete || (index === 2 && !session.basis))} onClick={() => setStep(index)}>
              {index + 1}. {label}
            </button>
          </li>
        ))}
      </ol>
      {error && <Notice tone="error">{error}</Notice>}

      {step === 0 && (
        <>
          <section className="card entry-form">
            <div className="field-grid">
              <label>
                Job title
                <TitleInput value={session.title} onChange={(title) => change((s) => ({ ...s, title }))} />
              </label>
              <label>
                Company
                <input value={session.company} maxLength={200} onChange={(e) => change((s) => ({ ...s, company: e.target.value }))} />
              </label>
            </div>
            <label>
              Start from
              <select
                value={session.resumeId ?? ''}
                onChange={(e) => change((s) => ({ ...s, resumeId: e.target.value, proposals: [], basis: null }))}
              >
                {!session.resumeId && <option value="">Choose a resume</option>}
                {resumes.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </label>
            <label>
              Job description
              <textarea
                rows={14}
                maxLength={50000}
                placeholder="Paste the full posting, including its requirements"
                value={session.description}
                onChange={(e) => change((s) => ({ ...s, description: e.target.value }))}
              />
            </label>
          </section>
          <div className="step-footer">
            {!complete && <span className="muted">Paste the posting to continue.</span>}
            <button className="primary" disabled={!complete} onClick={() => setStep(1)}>Choose what to lock <ArrowRight size={15} /></button>
          </div>
        </>
      )}

      {step === 1 && resume && (
        <>
          <p className="muted">Locked sections and entries stay exactly as they are on {resume.name}.</p>
          <Locks resume={resume} onChange={(edit) => updateResume(resume.id, (r) => edit(withLibrary(r, library)))} />
          <div className="step-footer">
            <button onClick={() => setStep(0)}>Back</button>
            <button className="primary" disabled={busy} onClick={() => void analyze()}>
              {busy && <Loader2 size={14} className="spin" />} Compare with posting <ArrowRight size={15} />
            </button>
          </div>
        </>
      )}

      {step === 2 && resume && (
        <Review
          session={session}
          resume={resume}
          job={job}
          stale={session.basis !== current}
          busy={busy}
          onAnalyze={() => void analyze()}
          onChange={change}
          onCreate={async (tailored) => {
            await commit((w) => ({
              ...w,
              resumes: [...w.resumes, tailored],
              sessions: w.sessions.map((s) => (s.id === session.id ? { ...s, resultResumeId: tailored.id, updatedAt: Date.now() } : s)),
            }));
            go({ name: 'builder', id: tailored.id });
          }}
        />
      )}
      {step > 0 && !resume && <Notice tone="warning">The resume this started from was deleted. Choose another in the first step.</Notice>}
    </div>
  );
}

function TitleInput({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  const [text, setText] = useState(value === 'New posting' ? '' : value);
  return (
    <input
      value={text}
      maxLength={200}
      placeholder="Software Engineer"
      onChange={(e) => {
        setText(e.target.value);
        onChange(e.target.value.trim() ? e.target.value : 'New posting');
      }}
    />
  );
}

function Locks({ resume, onChange }: { resume: Resume; onChange: (edit: (resume: Resume) => Resume) => void }) {
  const { library } = useWorkspace().workspace;
  const entries = allEntries(library);
  return (
    <div className="lock-list">
      {resume.sections.filter((s) => s.items.length > 0).map((section) => {
        const title = sectionTitle(section, library);
        return (
          <section className={`card ${section.locked ? 'is-locked' : ''}`} key={section.id}>
            <div className="card-heading">
              <h2>{title}</h2>
              <button
                aria-pressed={section.locked}
                onClick={() => onChange((r) => updateResumeSection(r, section.id, (s) => ({ ...s, locked: !s.locked })))}
              >
                {section.locked ? 'Unlock section' : 'Lock section'}
              </button>
            </div>
            <ul>
              {section.items.map((item) => {
                const fields = itemFields(item, entries);
                if (!fields) return null;
                const locked = section.locked || item.locked;
                return (
                  <li key={item.id}>
                    <span>
                      <strong>{fields.title}</strong>
                      <small>{subtitle(section.kind, fields)}</small>
                    </span>
                    {!(section.included && item.included) && <small className="muted">Not on this resume</small>}
                    {section.locked ? <small className="muted">Locked with section</small> : (
                      <LockButton
                        locked={locked}
                        name={fields.title}
                        onToggle={() => onChange((r) => updateItem(r, section.id, item.id, (i) => ({ ...i, locked: !i.locked })))}
                      />
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

const KIND_LABEL: Record<Proposal['kind'], string> = {
  include: 'Add',
  exclude: 'Remove',
  content: 'Edit',
  order: 'Reorder',
};

function Review({
  session,
  resume,
  job,
  stale,
  busy,
  onAnalyze,
  onChange,
  onCreate,
}: {
  session: TailoringSession;
  resume: Resume;
  job: { title: string; description: string };
  stale: boolean;
  busy: boolean;
  onAnalyze: () => void;
  onChange: (edit: (session: TailoringSession) => TailoringSession) => void;
  onCreate: (resume: Resume) => Promise<void>;
}) {
  const { workspace } = useWorkspace();
  const { library, resumes } = workspace;
  const entries = useMemo(() => allEntries(library), [library]);
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let disposed = false;
    services.ranker.rank(job, candidatesOf(resume, library)).then((r) => !disposed && setRanking(r), (e) => !disposed && setError(String(e)));
    return () => {
      disposed = true;
    };
  }, [job, resume, library]);

  const result = useMemo(() => applyProposals(resume, library, session.proposals), [resume, library, session.proposals]);
  const terms = ranking && coverage(ranking, result);
  const fit = fitOf(result, library);
  const count = (decision: Decision) => session.proposals.filter((p) => p.decision === decision).length;
  const decide = (decision: Decision, id?: string) =>
    onChange((s) => ({
      ...s,
      proposals: s.proposals.map((p) => (id === undefined ? p.decision === 'pending' : p.id === id) ? { ...p, decision } : p),
    }));
  // Rewording by hand creates an accepted change, or removes it when undone.
  const reword = (sectionId: string, itemId: string, original: Fields, next: Fields) =>
    onChange((s) => {
      const fields = changedFields(original, next);
      const existing = s.proposals.find((p) => p.kind === 'content' && p.itemId === itemId);
      if (existing)
        return {
          ...s,
          proposals: s.proposals.map((p) => (p === existing ? { ...p, fields, source: 'manual', decision: 'accepted' } : p)),
        };
      return {
        ...s,
        proposals: [
          ...s.proposals,
          { id: newId(), kind: 'content', sectionId, itemId, fields, order: [], reason: 'Reworded by you', terms: [], source: 'manual', decision: 'accepted' },
        ],
      };
    });
  const editable = result.sections
    .filter((s) => s.included && !s.locked)
    .flatMap((s) => s.items.filter((i) => i.included && !i.locked).map((i) => ({ section: s, item: i })))
    .filter(({ item }) => !session.proposals.some((p) => p.kind === 'content' && p.itemId === item.id));

  if (stale)
    return (
      <section className="card">
        <h2>Something changed since this comparison</h2>
        <p>
          The posting, {resume.name}, or your library was edited. Compare again so the proposals match the current
          content. This clears your earlier decisions.
        </p>
        <button className="primary" disabled={busy} onClick={onAnalyze}>{busy && <Loader2 size={14} className="spin" />} Compare again</button>
      </section>
    );
  return (
    <>
      {error && <Notice tone="error">{error}</Notice>}
      <section className="card">
        <div className="card-heading">
          <h2>Keyword match</h2>
          <FitBadge fit={fit} />
        </div>
        {terms && (
          <>
            <p className="chips">
              {terms.matched.length === 0 && <span className="muted">No shared keywords yet.</span>}
              {terms.matched.map((t) => <span className="chip on" key={t.key}><Check size={11} /> {t.label}</span>)}
            </p>
            {terms.missing.length > 0 && (
              <>
                <h3>In the posting, not on this version</h3>
                <p className="chips">{terms.missing.map((t) => <span className="chip" key={t.key}>{t.label}</span>)}</p>
                <p className="field-help">Add one to your library only if it is true of you.</p>
              </>
            )}
          </>
        )}
        <p className="field-help">
          Matches count shared words. They are computed on this computer without AI and do not predict how an employer will screen you.
        </p>
      </section>

      <section className="card ai-card">
        <Sparkles size={17} />
        <div>
          <strong>{services.paraphraser.info.name}</strong> <Unavailable service={services.paraphraser.info} />
          <p>{services.paraphraser.info.description} Until then, use Reword to edit text yourself.</p>
        </div>
      </section>

      <div className="card-heading bare">
        <h2>{plural(session.proposals.length, 'proposed change')}</h2>
        {count('pending') > 0 && (
          <>
            <button onClick={() => decide('rejected')}>Reject remaining</button>
            <button onClick={() => decide('accepted')}>Accept remaining</button>
          </>
        )}
      </div>
      {fit.status === 'over' && count('pending') === 0 && (
        <Notice tone="warning">
          Still over the page limit. Jobs, degrees, and locked content are never removed automatically. Shorten them, or
          change the limit or design after creating the resume.
        </Notice>
      )}
      {session.proposals.length === 0 && fit.status === 'fits' && (
        <Notice>Nothing to change: this resume already leads with your closest matches and fits its page limit.</Notice>
      )}
      {session.proposals.map((proposal) => (
        <ProposalCard
          key={proposal.id}
          proposal={proposal}
          resume={resume}
          result={result}
          onDecide={(decision) => decide(decision, proposal.id)}
          onReword={reword}
        />
      ))}

      {editable.length > 0 && (
        <section className="card">
          <h2>Reword something else</h2>
          <ul className="reword-list">
            {editable.map(({ section, item }) => {
              const fields = itemFields(item, entries)!;
              return (
                <li key={item.id}>
                  <span><strong>{fields.title}</strong> <small className="muted">{sectionTitle(section, library)}</small></span>
                  <button className="subtle" onClick={() => reword(section.id, item.id, fields, fields)}><Pencil size={13} /> Reword</button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      <div className="step-footer">
        <span className="muted">
          {count('accepted')} accepted{count('pending') > 0 && `, ${count('pending')} undecided and left out`}
        </span>
        <button
          className="primary"
          disabled={count('accepted') === 0}
          onClick={async () => {
            const name = uniqueName([resume.name, session.company || session.title].join(' – '), resumes.map((r) => r.name));
            try {
              await onCreate(duplicateResume(result, name));
            } catch (e) {
              setError(String(e));
            }
          }}
        >
          Create tailored resume
        </button>
      </div>
    </>
  );
}

function ProposalCard({
  proposal: p,
  resume,
  result,
  onDecide,
  onReword,
}: {
  proposal: Proposal;
  resume: Resume;
  result: Resume;
  onDecide: (decision: Decision) => void;
  onReword: (sectionId: string, itemId: string, original: Fields, next: Fields) => void;
}) {
  const { library } = useWorkspace().workspace;
  const entries = useMemo(() => allEntries(library), [library]);
  const section = resume.sections.find((s) => s.id === p.sectionId);
  const item = section?.items.find((i) => i.id === p.itemId);
  const original = item ? itemFields(item, entries) : null;
  const next = original && p.kind === 'content' ? { ...original, ...p.fields } : original;
  const [editing, setEditing] = useState(p.source === 'manual' && !Object.keys(p.fields).length);
  const [draft, setDraft] = useState<Fields | null>(null);
  if (!section || (p.kind !== 'order' && !original)) return null;
  const title = (id: string) => {
    const found = section.items.find((i) => i.id === id);
    return found ? itemFields(found, entries)?.title : '';
  };
  const claims = p.source === 'manual' && original && next ? unsupportedClaims(factSources(original), factSources(next)) : [];
  const before = section.items.filter((i) => p.order.includes(i.id)).map((i) => i.id);
  const hidden = p.kind === 'content' && !result.sections.find((s) => s.id === p.sectionId)?.items.find((i) => i.id === p.itemId)?.included;
  return (
    <section className={`card proposal ${p.decision}`} aria-label={`${KIND_LABEL[p.kind]} ${original?.title ?? sectionTitle(section, library)}`}>
      <div className="card-heading">
        <span className={`badge ${p.kind === 'exclude' ? 'warning' : p.kind === 'include' ? 'success' : 'info'}`}>{KIND_LABEL[p.kind]}</span>
        <div className="proposal-title">
          <h3>{original?.title ?? sectionTitle(section, library)}</h3>
          <small>
            {p.source === 'manual' ? 'Reworded by you' : p.reason}
            {p.terms.length > 0 && p.kind !== 'exclude' && `: ${p.terms.slice(0, 6).join(', ')}`}
          </small>
        </div>
        <div className="segmented" role="group" aria-label="Decision">
          <button aria-pressed={p.decision === 'accepted'} onClick={() => onDecide(p.decision === 'accepted' ? 'pending' : 'accepted')}><Check size={13} /> Accept</button>
          <button aria-pressed={p.decision === 'rejected'} onClick={() => onDecide(p.decision === 'rejected' ? 'pending' : 'rejected')}><X size={13} /> Reject</button>
        </div>
      </div>
      <div className="compare">
        <div>
          <h4>Original</h4>
          {p.kind === 'order' && <ol>{before.map((id) => <li key={id}>{title(id)}</li>)}</ol>}
          {p.kind === 'include' && <p className="muted">Not on {resume.name}</p>}
          {original && p.kind === 'exclude' && <EntryView kind={section.kind} fields={original} />}
          {original && next && p.kind === 'content' && <EntryView kind={section.kind} fields={original} other={next} side="old" />}
        </div>
        <div>
          <h4>Proposed</h4>
          {p.kind === 'order' && <ol>{p.order.map((id) => <li key={id}>{title(id)}</li>)}</ol>}
          {p.kind === 'exclude' && <p className="muted">Left off. It stays in your library.</p>}
          {original && p.kind === 'include' && <EntryView kind={section.kind} fields={original} />}
          {original && next && p.kind === 'content' && (editing ? (
            <EntryForm
              kind={section.kind}
              value={draft ?? next}
              onChange={(value) => {
                setDraft(value);
                if (value.title.trim()) onReword(section.id, p.itemId!, original, fieldsOf(value));
              }}
            />
          ) : (
            <EntryView kind={section.kind} fields={next} other={original} />
          ))}
        </div>
      </div>
      {p.kind === 'content' && (
        <div className="proposal-foot">
          <button className="subtle" onClick={() => { setEditing(!editing); setDraft(null); }}>
            <Pencil size={13} /> {editing ? 'Done' : 'Reword'}
          </button>
          {hidden && <small className="muted">Applies once this entry is added.</small>}
        </div>
      )}
      {claims.length > 0 && (
        <Notice tone="warning">Not in your original: <strong>{claims.join(', ')}</strong>. Keep it only if it is accurate.</Notice>
      )}
    </section>
  );
}
