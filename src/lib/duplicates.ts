// Matches imported entries against the library by normalized titles and the
// fields that identify each kind of entry.
import type { Fields, SectionKind } from './types';
import { FIELD_NAMES, canonicalDate, dateValue, displayUrl } from './sections';

const WORDS: Record<string, string> = {
  and: '',
  the: '',
  of: '',
  in: '',
  sr: 'senior',
  jr: 'junior',
  eng: 'engineer',
  engr: 'engineer',
  dev: 'developer',
  swe: 'software engineer',
  sde: 'software development engineer',
  mgr: 'manager',
  asst: 'assistant',
  assoc: 'associate',
  univ: 'university',
  internship: 'intern',
  bs: 'bachelor science',
  bsc: 'bachelor science',
  bachelors: 'bachelor',
  ba: 'bachelor arts',
  beng: 'bachelor engineering',
  basc: 'bachelor applied science',
  ms: 'master science',
  msc: 'master science',
  masters: 'master',
  ma: 'master arts',
  meng: 'master engineering',
  phd: 'doctor philosophy',
};
const COMPANY_SUFFIX = /\b(inc|llc|ltd|limited|corp|corporation|co|company|gmbh|plc)\b/g;

export function normalize(text: string): string {
  return text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/(?<=\w)[.'’](?=\w|\s|$)/g, '')
    .replace(/[^\p{L}\p{N}+#]+/gu, ' ')
    .trim()
    .split(' ')
    .map((word) => WORDS[word] ?? word)
    .filter(Boolean)
    .join(' ');
}
const organization = (text: string) => {
  const name = normalize(text);
  return name.replace(COMPANY_SUFFIX, '').replace(/\s+/g, ' ').trim() || name;
};

function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++)
      next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length];
}
/** 0 to 1 for already normalized text, by shared words or by spelling. */
export function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a || !b) return 0;
  const [left, right] = [new Set(a.split(' ')), new Set(b.split(' '))];
  const shared = [...left].filter((word) => right.has(word)).length;
  const words = (2 * shared) / (left.size + right.size);
  return Math.max(words, 1 - editDistance(a, b) / Math.max(a.length, b.length));
}
/** Whether every word of a multi-word title appears in the other title. */
function contains(a: string, b: string): boolean {
  const [short, long] = [a.split(' '), b.split(' ')].sort((x, y) => x.length - y.length);
  return short.length >= 2 && short.every((word) => long.includes(word));
}
function startDates(a: Fields, b: Fields): 'same' | 'different' | 'unknown' {
  const [x, y] = [dateValue(a.startDate), dateValue(b.startDate)];
  if (x === null || y === null) return 'unknown';
  // A year alone covers all twelve months of that year.
  const yearOnly = /^\d{4}$/.test(canonicalDate(a.startDate)) || /^\d{4}$/.test(canonicalDate(b.startDate));
  const same = yearOnly ? Math.floor(x / 12) === Math.floor(y / 12) : Math.abs(x - y) <= 2;
  return same ? 'same' : 'different';
}

/** How likely two entries describe the same thing; 0 means they do not. */
export function duplicateScore(kind: SectionKind, a: Fields, b: Fields): number {
  const [titleA, titleB] = [normalize(a.title), normalize(b.title)];
  const title = similarity(titleA, titleB);
  const [orgA, orgB] = [organization(a.organization), organization(b.organization)];
  const org = orgA && orgB ? similarity(orgA, orgB) : null;
  const dates = startDates(a, b);
  const score = title + (org ?? 0) + (dates === 'same' ? 1 : 0);
  switch (kind) {
    case 'projects':
      return title >= 0.85 || contains(titleA, titleB) ? score : 0;
    case 'certifications':
      return (title >= 0.85 || contains(titleA, titleB)) && (org === null || org >= 0.6) ? score : 0;
    case 'education':
      if (org !== null && org >= 0.7 && (title >= 0.6 || contains(titleA, titleB) || dates === 'same'))
        return score;
      return org === null && title >= 0.85 ? score : 0;
    case 'skills':
      return title >= 0.85 ? score : 0;
    default:
      if (org !== null) {
        // A reworded title still matches when the employer and start date do.
        const match = org >= 0.7 && (title >= 0.85 || (org >= 0.8 && dates === 'same'));
        return match ? score : 0;
      }
      return title >= 0.85 && dates !== 'different' ? score : 0;
  }
}

const comparable = (name: keyof Fields, value: string) => {
  if (name === 'startDate' || name === 'endDate') return canonicalDate(value).toLowerCase();
  return normalize(name === 'url' ? displayUrl(value) : value);
};
/** True when `imported` holds nothing that `existing` does not already have. */
export function addsNothing(existing: Fields, imported: Fields): boolean {
  return FIELD_NAMES.every((name) => {
    const [old, next] = [existing[name], imported[name]];
    if (Array.isArray(next)) {
      const known = new Set((old as string[]).map(normalize));
      return next.every((value) => known.has(normalize(value)));
    }
    return !next.trim() || comparable(name, next) === comparable(name, old as string);
  });
}
/** Starting point for a manual merge: keeps existing text and adds what is new. */
export function mergeFields(existing: Fields, imported: Fields): Fields {
  const merged = structuredClone(existing);
  for (const name of FIELD_NAMES) {
    if (name === 'bullets' || name === 'skills') {
      const threshold = name === 'bullets' ? 0.85 : 1;
      for (const value of imported[name])
        if (!merged[name].some((old) => similarity(normalize(old), normalize(value)) >= threshold))
          merged[name].push(value);
    } else if (!merged[name].trim()) merged[name] = imported[name];
  }
  return merged;
}
