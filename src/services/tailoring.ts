// The tailoring workflow: rank the library against a posting, propose a
// selection, then propose rewording when a paraphraser is available.
import type { Fields, Library, Proposal, Resume } from '../lib/types';
import type { Fit } from '../lib/layout';
import type { Candidate, JobPosting, JobTerm, Ranking, Services } from './contracts';
import { FIELD_NAMES, changedFields, newId } from '../lib/sections';
import { allEntries, itemFields, withLibrary } from '../lib/resume';
import { applyProposals } from '../lib/proposals';
import { unsupportedClaims } from '../lib/facts';

export const factSources = (fields: Fields): string[] => FIELD_NAMES.flatMap((name) => fields[name]);

/** Everything that could appear on the resume, with its resume-specific text. */
export function candidatesOf(resume: Resume, library: Library): Candidate[] {
  const entries = allEntries(library);
  return withLibrary(resume, library).sections.flatMap((section) =>
    section.items.flatMap((item) => {
      const fields = itemFields(item, entries);
      return fields ? [{ id: item.id, kind: section.kind, fields }] : [];
    }),
  );
}

/**
 * Changes whenever the posting, the resume, its locks, or any available entry
 * does, so proposals are never applied to content they were not made for.
 */
export function fingerprint(job: JobPosting, resume: Resume, library: Library): string {
  const { sections, style, profile } = withLibrary(resume, library);
  const text = JSON.stringify([job.title, job.description, sections, style, profile, library.profile, candidatesOf(resume, library)]);
  let [a, b] = [0xdeadbeef, 0x41c6ce57];
  for (let i = 0; i < text.length; i++) {
    a = Math.imul(a ^ text.charCodeAt(i), 2654435761);
    b = Math.imul(b ^ text.charCodeAt(i), 1597334677);
  }
  return [a, b, text.length].map((n) => (n >>> 0).toString(16)).join('-');
}

export async function proposeChanges(
  services: Services,
  job: JobPosting,
  resume: Resume,
  library: Library,
  fit: (resume: Resume) => Fit,
): Promise<Proposal[]> {
  const ranking = await services.ranker.rank(job, candidatesOf(resume, library));
  const proposals = await services.selector.select({ resume, library, ranking, fit });
  if (!services.paraphraser.info.available) return proposals;

  const draft = applyProposals(resume, library, proposals.map((p) => ({ ...p, decision: 'accepted' })));
  const entries = allEntries(library);
  const items = draft.sections
    .filter((s) => s.included && !s.locked)
    .flatMap((section) =>
      section.items.flatMap((item) => {
        const fields = item.included && !item.locked ? itemFields(item, entries) : null;
        return fields?.bullets.length ? [{ id: item.id, sectionId: section.id, kind: section.kind, fields }] : [];
      }),
    );
  const measured = fit(draft);
  const rewrites = await services.paraphraser.paraphrase({
    job,
    terms: ranking.terms,
    items: items.map(({ id, kind, fields }) => ({ id, kind, fields })),
    linesOver: measured.status === 'over' ? measured.lines : 0,
  });
  for (const rewrite of rewrites) {
    const item = items.find((i) => i.id === rewrite.id);
    // Never show a rewrite that contains a figure or name the source lacks.
    if (!item || unsupportedClaims(factSources(item.fields), rewrite.bullets).length) continue;
    const fields = changedFields(item.fields, { ...item.fields, bullets: rewrite.bullets });
    if (!Object.keys(fields).length) continue;
    const existing = proposals.find((p) => p.kind === 'content' && p.itemId === rewrite.id);
    if (existing) Object.assign(existing, { fields: { ...existing.fields, ...fields }, source: 'ai', reason: rewrite.reason });
    else
      proposals.push({
        id: newId(), kind: 'content', sectionId: item.sectionId, itemId: item.id, fields, order: [],
        reason: rewrite.reason, terms: [], source: 'ai', decision: 'pending',
      });
  }
  return proposals;
}

export interface Coverage {
  matched: JobTerm[];
  missing: JobTerm[];
}
/** Which posting terms appear on the resume as it currently stands. */
export function coverage(ranking: Ranking, resume: Resume): Coverage {
  const shown = new Set(
    resume.sections
      .filter((s) => s.included)
      .flatMap((s) => s.items.filter((i) => i.included))
      .flatMap((i) => ranking.entries.get(i.id)?.terms || []),
  );
  return {
    matched: ranking.terms.filter((t) => shown.has(t.label)),
    // Ordinary words mentioned once are not worth pointing out as gaps.
    missing: ranking.terms.filter((t) => !shown.has(t.label) && t.weight >= 1),
  };
}
