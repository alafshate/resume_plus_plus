// Chooses entries, bullets, and skills by keyword score within the page limit.
// Only selects and reorders the user's own text.
import type { Fields, Proposal, Resume, ResumeItem, ResumeSection } from '../../lib/types';
import type { ContentSelector, RankedEntry, SelectionRequest } from '../contracts';
import { KINDS, changedFields, newId, plural } from '../../lib/sections';
import { allEntries, itemFields, withLibrary } from '../../lib/resume';
import { applyProposals } from '../../lib/proposals';

const UNRANKED: RankedEntry = { score: 0, terms: [], bullets: [], skills: [] };
const MIN_BULLETS = 2;
const MAX_STEPS = 80;

const proposal = (
  kind: Proposal['kind'],
  sectionId: string,
  itemId: string | null,
  reason: string,
  extra: Partial<Proposal> = {},
): Proposal => ({
  id: newId(),
  kind,
  sectionId,
  itemId,
  fields: {},
  order: [],
  reason,
  terms: [],
  source: 'rules',
  decision: 'pending',
  ...extra,
});

export const keywordSelector: ContentSelector = {
  info: {
    name: 'Page-fit selection',
    description: 'Picks and orders your entries by keyword score to fit the page limit.',
    engine: 'rules',
    available: true,
  },
  async select({ resume, library, ranking, fit }: SelectionRequest): Promise<Proposal[]> {
    const base = withLibrary(resume, library);
    const entries = allEntries(library);
    const rank = (id: string) => ranking.entries.get(id) ?? UNRANKED;
    const open = base.sections.filter((s) => !s.locked);

    const included = new Set<string>();
    const excluded = new Set<string>();
    const bullets = new Map<string, { kept: number[]; all: string[] }>();
    const skills = new Map<string, string[]>();

    for (const section of open)
      for (const item of section.items) {
        const fields = itemFields(item, entries);
        if (item.locked || !fields) continue;
        const { score, terms, skills: scores } = rank(item.id);
        const shown = section.included && item.included;
        // Education is history the user chose to show or hide, not a keyword match.
        const relevant = section.kind === 'skills' ? terms.length > 0 : score >= 0.3 && terms.length >= 2;
        if (!shown) {
          if (!relevant || section.kind === 'education') continue;
          included.add(item.id);
        }
        if (section.kind === 'skills') {
          const wanted = (_: string, i: number) => (scores[i] ?? 0) > 0;
          const ordered = [
            ...fields.skills.filter(wanted),
            ...fields.skills.filter((s, i) => !wanted(s, i)),
          ];
          if (ordered.join('\n') !== fields.skills.join('\n'))
            skills.set(item.id, ordered);
        }
      }

    const isShown = (section: ResumeSection, item: ResumeItem) =>
      included.has(item.id) || (section.included && item.included && !excluded.has(item.id));
    const proposals = (): Proposal[] => {
      const list: Proposal[] = [];
      for (const section of open) {
        for (const item of section.items) {
          const { terms } = rank(item.id);
          if (included.has(item.id))
            list.push(proposal('include', section.id, item.id, `Matches ${plural(terms.length, 'keyword')} in the posting`, { terms }));
          if (excluded.has(item.id))
            list.push(
              proposal('exclude', section.id, item.id, terms.length ? 'Fewest matches; makes room within the page limit' : 'No matches in the posting; makes room within the page limit', { terms }),
            );
          const fields = itemFields(item, entries);
          if (!fields || !isShown(section, item)) continue;
          const cut = bullets.get(item.id);
          const next: Fields = {
            ...fields,
            bullets: cut ? cut.kept.map((i) => cut.all[i]) : fields.bullets,
            skills: skills.get(item.id) ?? fields.skills,
          };
          const changed = changedFields(fields, next);
          if (!Object.keys(changed).length) continue;
          const removed = cut ? cut.all.length - cut.kept.length : 0;
          list.push(
            proposal('content', section.id, item.id, removed ? `Leaves out ${plural(removed, 'bullet')} with the fewest matches to fit the page limit` : 'Moves skills named in the posting to the front', { fields: changed, terms }),
          );
        }
        const order = orderByScore(section, included, excluded, (id) => rank(id).score);
        if (order) list.push(proposal('order', section.id, null, 'Puts the closest matches first', { order }));
      }
      return list;
    };
    const draft = (): Resume =>
      applyProposals(base, library, proposals().map((p) => ({ ...p, decision: 'accepted' as const })));

    for (let step = 0; step < MAX_STEPS; step++) {
      const { status, lines } = fit(draft());
      if (status !== 'over') break;
      // Whatever contributes least goes first: a bullet, an addition, or an entry.
      const options: { value: number; lines: number; remove: () => void }[] = [];
      for (const section of open)
        for (const item of section.items) {
          const fields = itemFields(item, entries);
          if (!fields || item.locked || !isShown(section, item)) continue;
          const { score, bullets: scores } = rank(item.id);
          const kept = () => bullets.get(item.id)?.kept ?? fields.bullets.map((_, i) => i);
          const whole = 2 + kept().length;
          if (included.has(item.id))
            options.push({ value: score * 0.9, lines: whole, remove: () => included.delete(item.id) });
          // Removing a job or degree could leave an unexplained gap.
          else if (!KINDS[section.kind].chronological && section.kind !== 'skills')
            options.push({ value: score + 0.1, lines: whole, remove: () => excluded.add(item.id) });
          for (const index of kept()) {
            // Measurable results are worth keeping even without a keyword.
            const value = (scores[index] ?? 0) * 0.8 + (/\d/.test(fields.bullets[index]) ? 0.08 : 0);
            if (kept().length > MIN_BULLETS)
              options.push({
                value: value - index * 0.001,
                lines: 1,
                remove: () => {
                  const rest = kept().filter((i) => i !== index);
                  if (rest.length >= MIN_BULLETS) bullets.set(item.id, { kept: rest, all: fields.bullets });
                },
              });
          }
        }
      if (!options.length) break;
      options.sort((x, y) => x.value - y.value);
      // Far over the limit, remove several at once, then measure again. Counts
      // are low estimates, so stopping at half avoids removing too much.
      let freed = 0;
      for (const option of options) {
        option.remove();
        freed += option.lines;
        if (freed >= lines / 2) break;
      }
    }
    return proposals();
  },
};

/** New item order for a section, or null when it should stay as it is. */
function orderByScore(
  section: ResumeSection,
  included: Set<string>,
  excluded: Set<string>,
  score: (id: string) => number,
): string[] | null {
  if (KINDS[section.kind].chronological) return null;
  const shown = section.items.filter(
    (i) => (section.included && i.included && !excluded.has(i.id)) || included.has(i.id),
  );
  const movable = shown.filter((i) => !i.locked).sort((a, b) => score(b.id) - score(a.id));
  // Locked items keep their position; the others fill the places around them.
  const order = shown.map((item) => (item.locked ? item.id : movable.shift()!.id));
  return order.some((id, i) => id !== shown[i].id) ? order : null;
}
