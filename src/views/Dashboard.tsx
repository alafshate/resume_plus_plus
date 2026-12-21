import { ArrowRight, Check, FileText, Plus, Target, Upload } from 'lucide-react';
import type { Go } from '../App';
import { useWorkspace } from '../lib/workspace';
import { fitOf } from '../lib/measure';
import { plural } from '../lib/sections';
import { FitBadge, PageHeader, timeAgo } from '../components/common';

export default function Dashboard({ go }: { go: Go }) {
  const { workspace } = useWorkspace();
  const { library, resumes, sessions } = workspace;
  const entries = library.sections.reduce((sum, s) => sum + s.entries.length, 0);
  const recent = [...resumes].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
  const jobs = [...sessions].sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 5);
  const steps = [
    { done: !!library.profile.fullName && !!library.profile.email, label: 'Add your contact details', view: 'library' },
    { done: entries > 0, label: 'Fill your library, or import a resume you already have', view: 'library' },
    { done: resumes.length > 0, label: 'Build your first resume', view: 'resumes' },
    { done: sessions.length > 0, label: 'Tailor it to a job posting', view: 'tailoring' },
  ] as const;
  const next = steps.find((s) => !s.done);
  const name = library.profile.fullName.trim().split(/\s+/)[0];
  return (
    <div className="page">
      <PageHeader
        title={name ? `Welcome back, ${name}` : 'Welcome to resume++'}
        subtitle="Write your experience once, then shape it for each role."
      >
        <button onClick={() => go({ name: 'import' })}>
          <Upload size={15} /> Import resumes
        </button>
        <button className="primary" onClick={() => go({ name: 'resumes' })}>
          <Plus size={15} /> New resume
        </button>
      </PageHeader>

      {next && (
        <section className="card">
          <h2>Get set up</h2>
          <ol className="steps-list">
            {steps.map((step) => (
              <li key={step.label} className={step.done ? 'done' : ''}>
                <span className="step-mark">{step.done && <Check size={12} aria-label="Done" />}</span>
                {step.done ? <span>{step.label}</span> : (
                  <button className="link" onClick={() => go({ name: step.view })}>{step.label}</button>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="card">
        <div className="card-heading">
          <h2>Library</h2>
          <button className="subtle" onClick={() => go({ name: 'library' })}>
            Open library <ArrowRight size={14} />
          </button>
        </div>
        <dl className="counts">
          {library.sections.map((s) => (
            <div key={s.id}>
              <dd>{s.entries.length}</dd>
              <dt>{s.title}</dt>
            </div>
          ))}
        </dl>
      </section>

      <div className="columns">
        <section className="card">
          <h2>Recent resumes</h2>
          {recent.length === 0 && <p className="muted">Resumes you create appear here.</p>}
          <ul className="link-list">
            {recent.map((resume) => (
              <li key={resume.id}>
                <button onClick={() => go({ name: 'builder', id: resume.id })}>
                  <FileText size={16} />
                  <span>
                    <strong>{resume.name}</strong>
                    <small>Edited {timeAgo(resume.updatedAt)}</small>
                  </span>
                  <FitBadge fit={fitOf(resume, library)} />
                </button>
              </li>
            ))}
          </ul>
        </section>
        <section className="card">
          <h2>Recent job postings</h2>
          {jobs.length === 0 && <p className="muted">Postings you tailor for appear here.</p>}
          <ul className="link-list">
            {jobs.map((job) => {
              const open = job.proposals.filter((p) => p.decision === 'pending').length;
              return (
                <li key={job.id}>
                  <button onClick={() => go({ name: 'tailoring', id: job.id })}>
                    <Target size={16} />
                    <span>
                      <strong>{job.title}</strong>
                      <small>{[job.company, timeAgo(job.updatedAt)].filter(Boolean).join(' · ')}</small>
                    </span>
                    <span className="badge muted">
                      {job.resultResumeId ? 'Resume created' : open ? `${plural(open, 'change')} to review` : 'In progress'}
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      </div>
    </div>
  );
}
