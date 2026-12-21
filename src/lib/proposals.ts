// Applies accepted tailoring proposals to a copy of a resume.
import type { Library, Proposal, Resume, ResumeItem } from './types';
import { KINDS, dateValue } from './sections';
import { allEntries, editItem, itemFields, updateItem, updateResumeSection, withLibrary } from './resume';

/**
 * Only accepted proposals apply. Locks are enforced here as well as in the
 * selector, so no engine can change locked content.
 */
export function applyProposals(resume: Resume, library: Library, proposals: Proposal[]): Resume {
  const entries = allEntries(library);
  let next = withLibrary(resume, library);
  const accepted = proposals.filter((p) => p.decision === 'accepted');
  // Order proposals run last, once every included item is in place.
  for (const p of [...accepted.filter((p) => p.kind !== 'order'), ...accepted.filter((p) => p.kind === 'order')]) {
    const section = next.sections.find((s) => s.id === p.sectionId);
    if (!section || section.locked) continue;
    if (p.kind === 'order') {
      const place = new Map(p.order.map((id, index) => [id, index]));
      const slots = section.items.flatMap((item, index) => (place.has(item.id) && !item.locked ? [index] : []));
      const moving = slots
        .map((index) => section.items[index])
        .sort((a, b) => place.get(a.id)! - place.get(b.id)!);
      const items = [...section.items];
      slots.forEach((slot, index) => (items[slot] = moving[index]));
      next = updateResumeSection(next, section.id, (s) => ({ ...s, items }));
      continue;
    }
    const item = section.items.find((i) => i.id === p.itemId);
    const fields = item && itemFields(item, entries);
    if (!item || item.locked || !fields) continue;
    if (p.kind === 'exclude')
      next = updateItem(next, section.id, item.id, (i) => ({ ...i, included: false }));
    if (p.kind === 'content')
      next = updateItem(next, section.id, item.id, (i) => editItem(i, entries, { ...fields, ...p.fields }));
    if (p.kind === 'include')
      next = updateResumeSection(next, section.id, (s) => {
        // Including an entry of a hidden section shows that entry only.
        const items = s.items.map((i) => ({
          ...i,
          included: i.id === item.id || (s.included && i.included),
        }));
        return {
          ...s,
          included: true,
          items: KINDS[s.kind].chronological ? placeByDate(items, item.id, entries) : items,
        };
      });
  }
  return next;
}

/** Moves a newly included item before the first shown item that is older. */
function placeByDate(items: ResumeItem[], id: string, entries: ReturnType<typeof allEntries>) {
  const recency = (item: ResumeItem) => {
    const fields = itemFields(item, entries);
    return fields ? (dateValue(fields.endDate) ?? dateValue(fields.startDate)) : null;
  };
  const from = items.findIndex((i) => i.id === id);
  const own = recency(items[from]);
  if (own === null) return items;
  const rest = items.filter((i) => i.id !== id);
  const older = rest.findIndex((i) => i.included && (recency(i) ?? Infinity) < own);
  if (older < 0) return items;
  return [...rest.slice(0, older), items[from], ...rest.slice(older)];
}
