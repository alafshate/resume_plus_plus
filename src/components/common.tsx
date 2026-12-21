import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Clock3, Lock, LockOpen, X } from 'lucide-react';
import type { Fields, SectionKind } from '../lib/types';
import type { Fit } from '../lib/layout';
import type { ServiceInfo } from '../services/contracts';
import { KINDS, formatRange, plural } from '../lib/sections';

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        {subtitle && <p>{subtitle}</p>}
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}
export function Empty({ icon, title, children, action }: { icon: ReactNode; title: string; children: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="empty-icon">{icon}</span>
      <h2>{title}</h2>
      <p>{children}</p>
      {action}
    </div>
  );
}
export function Notice({ tone = 'info', children, onDismiss }: { tone?: 'info' | 'warning' | 'error' | 'success'; children: ReactNode; onDismiss?: () => void }) {
  return (
    <div className={`notice ${tone}`} role={tone === 'error' ? 'alert' : 'status'}>
      {tone === 'success' ? <CheckCircle2 size={16} /> : tone === 'info' ? null : <AlertTriangle size={16} />}
      <div>{children}</div>
      {onDismiss && (
        <button className="icon-button" aria-label="Dismiss" onClick={onDismiss}>
          <X size={15} />
        </button>
      )}
    </div>
  );
}
export function LockButton({ locked, name, onToggle }: { locked: boolean; name: string; onToggle: () => void }) {
  return (
    <button
      type="button"
      className={`icon-button lock ${locked ? 'on' : ''}`}
      aria-pressed={locked}
      aria-label={`Lock ${name} during tailoring`}
      title={locked ? 'Locked: tailoring will not change this' : 'Lock so tailoring does not change this'}
      onClick={onToggle}
    >
      {locked ? <Lock size={14} /> : <LockOpen size={14} />}
    </button>
  );
}

const fitText = ({ status, pages, limit, lines }: Fit) =>
  status === 'over'
    ? `${plural(lines, 'line')} over the ${limit}-page limit`
    : `${pages} of ${plural(limit, 'page')} · ${lines ? `${plural(lines, 'line')} free` : 'full'}`;
export function FitBadge({ fit }: { fit: Fit }) {
  return <span className={`badge ${fit.status === 'over' ? 'warning' : 'success'}`}>{fitText(fit)}</span>;
}
/** Marks functionality that depends on an AI service that does not exist yet. */
export function Unavailable({ service }: { service: ServiceInfo }) {
  return (
    <span className="badge muted" title={service.description}>
      <Clock3 size={11} /> Not available yet
    </span>
  );
}
export const timeAgo = (time: number, now = Date.now()) => {
  const minutes = Math.floor((now - time) / 60000);
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 24 * 60) return `${Math.floor(minutes / 60)} h ago`;
  if (minutes < 7 * 24 * 60) return plural(Math.floor(minutes / 1440), 'day') + ' ago';
  return new Date(time).toLocaleDateString(undefined, { dateStyle: 'medium' });
};

/** Read-only entry. With `other`, marks what differs from that version. */
export function EntryView({ kind, fields, other, side = 'new' }: { kind: SectionKind; fields: Fields; other?: Fields; side?: 'old' | 'new' }) {
  const mark = (differs: boolean) => (other && differs ? `changed ${side}` : '');
  const cell = (name: 'title' | 'organization' | 'location' | 'details' | 'url') =>
    fields[name] && <span className={mark(fields[name] !== other?.[name])}>{fields[name]}</span>;
  const dates = formatRange(fields.startDate, fields.endDate);
  const otherDates = other && formatRange(other.startDate, other.endDate);
  // A list with the same items in another order is marked as a whole.
  const reordered =
    !!other &&
    fields.skills.join('\n') !== other.skills.join('\n') &&
    [...fields.skills].sort().join('\n') === [...other.skills].sort().join('\n');
  const meta = [cell('organization'), cell('location'), cell('details'), cell('url')].filter(Boolean);
  return (
    <div className="entry-view">
      <div className="entry-view-title">
        <strong>{cell('title')}</strong>
        {dates && <span className={mark(dates !== otherDates)}>{dates}</span>}
      </div>
      {meta.length > 0 && (
        <p className="entry-view-meta">
          {meta.map((part, i) => (
            <span key={i}>
              {i > 0 && ' · '}
              {part}
            </span>
          ))}
        </p>
      )}
      {fields.bullets.length > 0 && (
        <ul>
          {fields.bullets.map((bullet, i) => (
            <li key={i} className={mark(!other?.bullets.includes(bullet))}>
              {bullet}
            </li>
          ))}
        </ul>
      )}
      {fields.skills.length > 0 && (
        <p className={mark(reordered)}>
          {fields.skills.map((skill, i) => (
            <span key={i}>
              {i > 0 && ', '}
              <span className={reordered ? '' : mark(!other?.skills.includes(skill))}>{skill}</span>
            </span>
          ))}
        </p>
      )}
      {KINDS[kind].bullets && !fields.bullets.length && !!other?.bullets.length && <p className="muted">No bullet points</p>}
    </div>
  );
}
