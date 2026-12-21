// Decides what an import adds, what it already has, and what needs the user's
// decision. Nothing here overwrites library content without a resolution.
import type { Entry, Fields, Library, LibrarySection, Profile, SectionKind } from './types';
import { KINDS, cleanFields, displayUrl, newId } from './sections';
import { allEntries, updateSection } from './resume';
import { addsNothing, duplicateScore, normalize } from './duplicates';

export interface ExtractedSection {
  kind: SectionKind;
  title: string;
  entries: Fields[];
}
export interface ExtractedResume {
  profile: Profile;
  sections: ExtractedSection[];
}
/** An extracted entry the user can correct or skip before merging. */
export interface Draft {
  id: string;
  source: string;
  kind: SectionKind;
  sectionTitle: string;
  fields: Fields;
  selected: boolean;
}
export type ProfileField = Exclude<keyof Profile, 'links'>;
export const PROFILE_LABELS: Record<ProfileField, string> = {
  fullName: 'Name',
  headline: 'Headline',
  email: 'Email',
  phone: 'Phone',
  location: 'Location',
  summary: 'Summary',
};
export interface ProfileConflict {
  field: ProfileField;
  existing: string;
  options: { value: string; source: string }[];
}
export interface Conflict {
  id: string;
  draft: Draft;
  /** The library entry, or an addition from another file in this import. */
  targetId: string;
  /** File name when the target also comes from this import. */
  targetSource: string | null;
}
export interface ImportPlan {
  additions: Draft[];
  /** New skills for groups that already exist. */
  skills: { entryId: string; title: string; skills: string[]; source: string }[];
  conflicts: Conflict[];
  unchanged: Draft[];
  profile: { fills: Partial<Profile>; links: string[]; conflicts: ProfileConflict[] };
}
export type Resolution =
  | { action: 'existing' | 'imported' | 'both' }
  | { action: 'merge'; fields: Fields };
export type ProfileChoices = Partial<Record<ProfileField, string>>;

export const toDrafts = (source: string, extracted: ExtractedResume): Draft[] =>
  extracted.sections.flatMap((section) =>
    section.entries.map((fields) => ({
      id: newId(),
      source,
      kind: section.kind,
      sectionTitle: section.title,
      fields,
      selected: true,
    })),
  );

const findSection = (library: Library, draft: Pick<Draft, 'kind' | 'sectionTitle'>) =>
  library.sections.find(
    (s) =>
      s.kind === draft.kind &&
      (draft.kind !== 'custom' || normalize(s.title) === normalize(draft.sectionTitle)),
  );
const sameProfileValue = (field: ProfileField, a: string, b: string) =>
  field === 'phone'
    ? a.replace(/\D/g, '').slice(-10) === b.replace(/\D/g, '').slice(-10)
    : normalize(a) === normalize(b);

export function planImport(
  library: Library,
  drafts: Draft[],
  profiles: { source: string; profile: Profile }[],
): ImportPlan {
  const plan: ImportPlan = {
    additions: [],
    skills: [],
    conflicts: [],
    unchanged: [],
    profile: { fills: {}, links: [], conflicts: [] },
  };
  const known = new Set(
    library.sections.flatMap((s) => s.entries.flatMap((e) => e.skills.map(normalize))),
  );
  const groups = library.sections.filter((s) => s.kind === 'skills').flatMap((s) => s.entries);

  for (const original of drafts) {
    if (!original.selected) continue;
    const draft = { ...original, fields: cleanFields(original.fields) };
    if (draft.kind === 'skills') {
      const skills = draft.fields.skills.filter((skill) => {
        const key = normalize(skill);
        return !known.has(key) && !!known.add(key);
      });
      if (!skills.length) {
        plan.unchanged.push(draft);
        continue;
      }
      const isGroup = (other: Fields) => duplicateScore('skills', other, draft.fields) > 0;
      const group = groups.find(isGroup);
      const added = plan.additions.find((a) => a.kind === 'skills' && isGroup(a.fields));
      if (group)
        plan.skills.push({ entryId: group.id, title: group.title, skills, source: draft.source });
      else if (added) added.fields.skills.push(...skills);
      else plan.additions.push({ ...draft, fields: { ...draft.fields, skills } });
      continue;
    }
    const section = findSection(library, draft);
    const candidates = [
      ...(section?.entries.map((e) => ({ id: e.id, fields: e as Fields, source: null })) || []),
      ...plan.additions
        .filter(
          (a) =>
            a.kind === draft.kind &&
            (a.kind !== 'custom' || normalize(a.sectionTitle) === normalize(draft.sectionTitle)),
        )
        .map((a) => ({ id: a.id, fields: a.fields, source: a.source as string | null })),
    ]
      .map((c) => ({ ...c, score: duplicateScore(draft.kind, c.fields, draft.fields) }))
      .filter((c) => c.score > 0)
      .sort((a, b) => b.score - a.score);
    if (!candidates.length) plan.additions.push(draft);
    else if (candidates.some((c) => addsNothing(c.fields, draft.fields))) plan.unchanged.push(draft);
    else
      plan.conflicts.push({
        id: draft.id,
        draft,
        targetId: candidates[0].id,
        targetSource: candidates[0].source,
      });
  }

  const links = new Set(library.profile.links.map((l) => displayUrl(l).toLowerCase()));
  for (const { source, profile } of profiles) {
    for (const field of Object.keys(PROFILE_LABELS) as ProfileField[]) {
      const value = profile[field].trim();
      if (!value) continue;
      const existing = library.profile[field].trim() || plan.profile.fills[field] || '';
      if (!existing) plan.profile.fills[field] = value;
      else if (!sameProfileValue(field, existing, value)) {
        let conflict = plan.profile.conflicts.find((c) => c.field === field);
        if (!conflict) plan.profile.conflicts.push((conflict = { field, existing, options: [] }));
        if (!conflict.options.some((o) => sameProfileValue(field, o.value, value)))
          conflict.options.push({ value, source });
      }
    }
    for (const link of profile.links) {
      const key = displayUrl(link).toLowerCase();
      if (key && !links.has(key) && links.size < 12) {
        links.add(key);
        plan.profile.links.push(link);
      }
    }
  }
  return plan;
}

function addEntry(library: Library, draft: Draft, id: string): Library {
  const entry: Entry = { id, ...draft.fields };
  const existing = findSection(library, draft);
  if (existing) return updateSection(library, existing.id, (s) => ({ ...s, entries: [...s.entries, entry] }));
  const section: LibrarySection = {
    id: newId(),
    kind: draft.kind,
    title: draft.sectionTitle || KINDS[draft.kind].label,
    entries: [entry],
  };
  return { ...library, sections: [...library.sections, section] };
}

/** Applies a plan. Conflicts without a resolution keep the existing version. */
export function applyImport(
  library: Library,
  plan: ImportPlan,
  resolutions: Record<string, Resolution>,
  choices: ProfileChoices = {},
): Library {
  let next = plan.additions.reduce((lib, draft) => addEntry(lib, draft, draft.id), library);
  const replace = (id: string, change: (entry: Entry) => Entry) => {
    next = {
      ...next,
      sections: next.sections.map((s) => ({
        ...s,
        entries: s.entries.map((e) => (e.id === id ? change(e) : e)),
      })),
    };
  };
  for (const { entryId, skills } of plan.skills)
    replace(entryId, (e) => ({ ...e, skills: [...e.skills, ...skills] }));
  for (const conflict of plan.conflicts) {
    const resolution = resolutions[conflict.id];
    if (!resolution || resolution.action === 'existing') continue;
    if (resolution.action === 'both') next = addEntry(next, conflict.draft, conflict.id);
    else {
      const fields = resolution.action === 'merge' ? cleanFields(resolution.fields) : conflict.draft.fields;
      replace(conflict.targetId, (e) => ({ id: e.id, ...fields }));
    }
  }
  return {
    ...next,
    profile: {
      ...next.profile,
      ...plan.profile.fills,
      ...choices,
      links: [...next.profile.links, ...plan.profile.links],
    },
  };
}

/** The entry a conflict would change, including earlier decisions in this import. */
export function conflictTarget(
  library: Library,
  plan: ImportPlan,
  resolutions: Record<string, Resolution>,
  index: number,
): Entry | undefined {
  const before = { ...plan, conflicts: plan.conflicts.slice(0, index) };
  return allEntries(applyImport(library, before, resolutions)).get(plan.conflicts[index].targetId);
}
/** Decisions that replace or change content already in the library. */
export const overwrites = (
  plan: ImportPlan,
  resolutions: Record<string, Resolution>,
  choices: ProfileChoices,
): string[] => [
  ...(Object.keys(choices) as ProfileField[]).map((field) => PROFILE_LABELS[field]),
  ...plan.conflicts
    .filter((c) => !c.targetSource && ['imported', 'merge'].includes(resolutions[c.id]?.action))
    .map((c) => c.draft.fields.title),
];
