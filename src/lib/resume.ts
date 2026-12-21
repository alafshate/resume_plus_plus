// Every change to the library or a resume is a pure function that returns a new
// value, so views stay simple and the rules can be tested without a window.
import type {
  Entry,
  Fields,
  Library,
  LibrarySection,
  Profile,
  Resume,
  ResumeItem,
  ResumeSection,
  SectionKind,
  Style,
  Workspace,
} from './types';
import { changedFields, fieldsOf, newId } from './sections';

export interface ResolvedItem {
  id: string;
  fields: Fields;
}
export interface ResolvedSection {
  id: string;
  kind: SectionKind;
  title: string;
  items: ResolvedItem[];
}
export interface ResolvedResume {
  profile: Profile;
  sections: ResolvedSection[];
}

export function move<T>(list: T[], from: number, to: number): T[] {
  if (from < 0 || to < 0 || from >= list.length || to >= list.length || from === to) return list;
  const next = [...list];
  next.splice(to, 0, ...next.splice(from, 1));
  return next;
}
export const moveById = <T extends { id: string }>(list: T[], id: string, targetId: string) =>
  move(
    list,
    list.findIndex((x) => x.id === id),
    list.findIndex((x) => x.id === targetId),
  );
const replace = <T extends { id: string }>(list: T[], id: string, change: (value: T) => T) =>
  list.map((value) => (value.id === id ? change(value) : value));

/* ---------- Library ---------- */

export const allEntries = (library: Library): Map<string, Entry> =>
  new Map(library.sections.flatMap((s) => s.entries.map((e) => [e.id, e] as const)));

export const updateSection = (
  library: Library,
  id: string,
  change: (section: LibrarySection) => LibrarySection,
): Library => ({ ...library, sections: replace(library.sections, id, change) });

export const saveEntry = (library: Library, sectionId: string, entry: Entry): Library =>
  updateSection(library, sectionId, (s) => ({
    ...s,
    entries: s.entries.some((e) => e.id === entry.id)
      ? replace(s.entries, entry.id, () => entry)
      : [...s.entries, entry],
  }));

/** Names of the resumes that currently show an entry or any entry of a section. */
export const usedBy = (workspace: Workspace, id: string): string[] =>
  workspace.resumes
    .filter((r) =>
      r.sections.some(
        (s) =>
          s.included &&
          ((s.id === id && s.items.some((i) => i.included)) ||
            s.items.some((i) => i.id === id && i.included)),
      ),
    )
    .map((r) => r.name);

// Deleting library content must not silently change a finished resume: entries it
// shows become detached copies, and entries it does not show are dropped.
const detachItem = (item: ResumeItem, entry: Entry | undefined): ResumeItem[] => {
  if (item.detached) return [item];
  if (!item.included || !entry) return [];
  return [{ ...item, detached: true, overrides: { ...fieldsOf(entry), ...item.overrides } }];
};
export function deleteEntry(workspace: Workspace, sectionId: string, id: string): Workspace {
  const entry = allEntries(workspace.library).get(id);
  return {
    ...workspace,
    library: updateSection(workspace.library, sectionId, (s) => ({
      ...s,
      entries: s.entries.filter((e) => e.id !== id),
    })),
    resumes: workspace.resumes.map((r) => ({
      ...r,
      sections: r.sections.map((s) => ({
        ...s,
        items: s.items.flatMap((i) => (i.id === id ? detachItem(i, entry) : [i])),
      })),
    })),
  };
}
export function deleteSection(workspace: Workspace, id: string): Workspace {
  const removed = workspace.library.sections.find((s) => s.id === id);
  if (!removed) return workspace;
  const entries = new Map(removed.entries.map((e) => [e.id, e]));
  return {
    ...workspace,
    library: {
      ...workspace.library,
      sections: workspace.library.sections.filter((s) => s.id !== id),
    },
    resumes: workspace.resumes.map((r) => ({
      ...r,
      sections: r.sections.flatMap((s) => {
        if (s.id !== id) return [s];
        const items = s.items.flatMap((i) => detachItem(i, entries.get(i.id)));
        return items.length
          ? [{ ...s, detached: true, title: s.title ?? removed.title, items }]
          : [];
      }),
    })),
  };
}

/* ---------- Resumes ---------- */

const linkedItem = (id: string, included: boolean): ResumeItem => ({
  id,
  detached: false,
  included,
  locked: false,
  overrides: {},
});
const linkedSection = (section: LibrarySection, included: boolean): ResumeSection => ({
  id: section.id,
  detached: false,
  kind: section.kind,
  title: null,
  included,
  locked: false,
  items: included ? section.entries.map((e) => linkedItem(e.id, true)) : [],
});
export function createResume(name: string, library: Library, style: Style, all: boolean): Resume {
  const now = Date.now();
  return {
    id: newId(),
    name: name.trim(),
    createdAt: now,
    updatedAt: now,
    profile: {},
    sections: library.sections.map((s) => ({ ...linkedSection(s, all), included: true })),
    style: { ...style, margins: { ...style.margins } },
  };
}
export const duplicateResume = (resume: Resume, name: string): Resume => {
  const now = Date.now();
  return { ...structuredClone(resume), id: newId(), name, createdAt: now, updatedAt: now };
};
/** "General copy", then "General copy 2", without exceeding the name limit. */
export function uniqueName(name: string, taken: string[]): string {
  const used = new Set(taken.map((t) => t.toLowerCase()));
  const base = name.slice(0, 110);
  for (let n = 1; ; n++) {
    const candidate = n === 1 ? base : `${base} ${n}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * The resume with every library section and entry present, so new library
 * content is available to select. Additions are excluded until chosen.
 */
export function withLibrary(resume: Resume, library: Library): Resume {
  const present = new Set(resume.sections.map((s) => s.id));
  const byId = new Map(library.sections.map((s) => [s.id, s]));
  const sections = resume.sections.map((s) => {
    const known = new Set(s.items.map((i) => i.id));
    const missing = byId.get(s.id)?.entries.filter((e) => !known.has(e.id)) || [];
    return missing.length
      ? { ...s, items: [...s.items, ...missing.map((e) => linkedItem(e.id, false))] }
      : s;
  });
  const added = library.sections
    .filter((s) => !present.has(s.id))
    .map((s) => ({ ...linkedSection(s, false), items: s.entries.map((e) => linkedItem(e.id, false)) }));
  return { ...resume, sections: [...sections, ...added] };
}
export const updateResumeSection = (
  resume: Resume,
  id: string,
  change: (section: ResumeSection) => ResumeSection,
): Resume => ({ ...resume, sections: replace(resume.sections, id, change) });
export const updateItem = (
  resume: Resume,
  sectionId: string,
  id: string,
  change: (item: ResumeItem) => ResumeItem,
): Resume =>
  updateResumeSection(resume, sectionId, (s) => ({ ...s, items: replace(s.items, id, change) }));

/** An item's content in this resume, or null if it no longer exists. */
export function itemFields(item: ResumeItem, entries: Map<string, Entry>): Fields | null {
  if (item.detached) return item.overrides as Fields;
  const entry = entries.get(item.id);
  return entry ? { ...fieldsOf(entry), ...item.overrides } : null;
}
/** Stores new content for one resume, keeping only what differs from the library. */
export function editItem(item: ResumeItem, entries: Map<string, Entry>, next: Fields): ResumeItem {
  const entry = item.detached ? undefined : entries.get(item.id);
  return { ...item, overrides: entry ? changedFields(entry, next) : fieldsOf(next) };
}
export const sectionTitle = (section: ResumeSection, library: Library) =>
  section.title ?? library.sections.find((s) => s.id === section.id)?.title ?? '';

/** What the resume shows: only included sections and entries that have content. */
export function resolveResume(resume: Resume, library: Library): ResolvedResume {
  const entries = allEntries(library);
  return {
    profile: { ...library.profile, ...resume.profile },
    sections: resume.sections
      .filter((s) => s.included)
      .map((s) => ({
        id: s.id,
        kind: s.kind,
        title: sectionTitle(s, library),
        items: s.items.flatMap((i) => {
          const fields = i.included ? itemFields(i, entries) : null;
          return fields ? [{ id: i.id, fields }] : [];
        }),
      }))
      .filter((s) => s.items.length > 0),
  };
}
