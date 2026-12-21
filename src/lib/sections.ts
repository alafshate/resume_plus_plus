import type { Entry, Fields, SectionKind } from './types';

export type TextField = Exclude<keyof Fields, 'bullets' | 'skills'>;
interface FieldSpec {
  field: TextField;
  label: string;
  placeholder?: string;
}
interface KindSpec {
  label: string;
  /** Singular noun for buttons and messages. */
  noun: string;
  fields: FieldSpec[];
  bullets: boolean;
  skills: boolean;
  /** Dated history stays in chronological order when tailoring. */
  chronological: boolean;
}

const dates: FieldSpec[] = [
  { field: 'startDate', label: 'Start date', placeholder: 'Jan 2024' },
  { field: 'endDate', label: 'End date', placeholder: 'Present' },
];
const role = (title: string, organization: string): FieldSpec[] => [
  { field: 'title', label: title },
  { field: 'organization', label: organization },
  { field: 'location', label: 'Location', placeholder: 'City, State or Remote' },
  ...dates,
];
export const KINDS: Record<SectionKind, KindSpec> = {
  experience: {
    label: 'Work experience',
    noun: 'position',
    fields: role('Job title', 'Company'),
    bullets: true,
    skills: false,
    chronological: true,
  },
  projects: {
    label: 'Projects',
    noun: 'project',
    fields: [
      { field: 'title', label: 'Project name' },
      { field: 'details', label: 'Technologies', placeholder: 'React, Rust, PostgreSQL' },
      { field: 'organization', label: 'Organization' },
      ...dates,
      { field: 'url', label: 'Link', placeholder: 'github.com/you/project' },
    ],
    bullets: true,
    skills: false,
    chronological: false,
  },
  education: {
    label: 'Education',
    noun: 'education entry',
    fields: [
      ...role('Degree or program', 'School'),
      { field: 'details', label: 'Details', placeholder: 'GPA, honors, or relevant coursework' },
    ],
    bullets: true,
    skills: false,
    chronological: true,
  },
  volunteering: {
    label: 'Volunteering',
    noun: 'volunteer role',
    fields: role('Role', 'Organization'),
    bullets: true,
    skills: false,
    chronological: true,
  },
  skills: {
    label: 'Skills',
    noun: 'skill group',
    fields: [{ field: 'title', label: 'Group name', placeholder: 'Languages' }],
    bullets: false,
    skills: true,
    chronological: false,
  },
  certifications: {
    label: 'Certifications',
    noun: 'certification',
    fields: [
      { field: 'title', label: 'Certification' },
      { field: 'organization', label: 'Issuer' },
      { field: 'startDate', label: 'Issued', placeholder: 'Jan 2024' },
      { field: 'endDate', label: 'Expires', placeholder: 'Jan 2027' },
      { field: 'url', label: 'Credential link' },
    ],
    bullets: false,
    skills: false,
    chronological: false,
  },
  custom: {
    label: 'Custom section',
    noun: 'entry',
    fields: [
      ...role('Title', 'Organization'),
      { field: 'details', label: 'Details' },
      { field: 'url', label: 'Link' },
    ],
    bullets: true,
    skills: false,
    chronological: false,
  },
};

export const FIELD_NAMES: (keyof Fields)[] = [
  'title',
  'organization',
  'location',
  'startDate',
  'endDate',
  'url',
  'details',
  'bullets',
  'skills',
];
export const emptyFields = (): Fields => ({
  title: '',
  organization: '',
  location: '',
  startDate: '',
  endDate: '',
  url: '',
  details: '',
  bullets: [],
  skills: [],
});
export const fieldsOf = (value: Fields): Fields => ({
  title: value.title,
  organization: value.organization,
  location: value.location,
  startDate: value.startDate,
  endDate: value.endDate,
  url: value.url,
  details: value.details,
  bullets: [...value.bullets],
  skills: [...value.skills],
});
export const newId = () => crypto.randomUUID();
export const newEntry = (fields: Partial<Fields> = {}): Entry => ({
  id: newId(),
  ...emptyFields(),
  ...fields,
});

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
/** The fields of `next` that differ from `base`. */
export function changedFields(base: Fields, next: Fields): Partial<Fields> {
  return Object.fromEntries(
    FIELD_NAMES.filter((name) => !same(base[name], next[name])).map((name) => [name, next[name]]),
  );
}

export const LIMITS: Record<TextField, number> = {
  title: 300,
  organization: 300,
  location: 200,
  startDate: 40,
  endDate: 40,
  url: 500,
  details: 1000,
};
/** Trims text, drops empty list items, and stores recognized dates consistently. */
export function cleanFields(fields: Fields): Fields {
  const lines = (values: string[]) =>
    values.map((value) => value.replace(/\s+/g, ' ').trim()).filter(Boolean);
  const clean = fieldsOf(fields);
  for (const name of Object.keys(LIMITS) as TextField[]) clean[name] = clean[name].trim();
  clean.startDate = canonicalDate(clean.startDate);
  clean.endDate = canonicalDate(clean.endDate);
  clean.bullets = lines(clean.bullets);
  const seen = new Set<string>();
  clean.skills = lines(clean.skills).filter((skill) => {
    const key = skill.toLowerCase();
    return !seen.has(key) && !!seen.add(key);
  });
  return clean;
}

const MONTHS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
];
/**
 * Reduces "Jan 2024", "01/2024", "2024-01", "2024", and "Present" to `2024-01`,
 * `2024`, or `present`. Anything else, such as "Expected 2027", stays as typed.
 */
export function canonicalDate(value: string): string {
  const text = value.trim();
  if (/^(present|current|now|today|ongoing)$/i.test(text)) return 'present';
  if (/^\d{4}$/.test(text)) return text;
  const iso = text.match(/^(\d{4})[-/.](\d{1,2})$/);
  const numeric = text.match(/^(\d{1,2})[-/.](\d{4})$/);
  const [year, month] = iso ? [iso[1], +iso[2]] : numeric ? [numeric[2], +numeric[1]] : ['', 0];
  if (year && month >= 1 && month <= 12) return `${year}-${String(month).padStart(2, '0')}`;
  const named = text.match(/^([a-z]{3,9})\.?,?\s+(\d{4})$/i);
  const index = named ? MONTHS.findIndex((m) => m.toLowerCase().startsWith(named[1].toLowerCase())) : -1;
  return index < 0 ? text : `${named![2]}-${String(index + 1).padStart(2, '0')}`;
}

export type DateFormat = 'short' | 'long' | 'numeric';
export function formatDate(value: string, format: DateFormat = 'short'): string {
  const date = canonicalDate(value);
  if (date === 'present') return 'Present';
  const parts = date.match(/^(\d{4})-(\d{2})$/);
  if (!parts) return date;
  const month = MONTHS[+parts[2] - 1];
  if (format === 'numeric') return `${parts[2]}/${parts[1]}`;
  return `${format === 'long' ? month : month.slice(0, 3)} ${parts[1]}`;
}
export function formatRange(start: string, end: string, format?: DateFormat): string {
  const [from, to] = [formatDate(start, format), formatDate(end, format)];
  if (from && to && from !== to) return `${from} – ${to}`;
  return from || to;
}
/** Months since year 0, or null when the text is not a recognized date. */
export function dateValue(value: string): number | null {
  const date = canonicalDate(value);
  if (date === 'present') return Infinity;
  const parts = date.match(/^(\d{4})(?:-(\d{2}))?$/);
  return parts ? +parts[1] * 12 + (parts[2] ? +parts[2] - 1 : 0) : null;
}

/** One-line description of an entry for lists. */
export function subtitle(kind: SectionKind, fields: Fields, format?: DateFormat): string {
  if (kind === 'skills') return fields.skills.join(', ');
  return [
    fields.organization,
    kind === 'projects' ? fields.details : '',
    formatRange(fields.startDate, fields.endDate, format),
  ]
    .filter(Boolean)
    .join(' · ');
}
export const plural = (count: number, noun: string) => {
  const many = noun.endsWith('y') ? `${noun.slice(0, -1)}ies` : `${noun}s`;
  return `${count} ${count === 1 ? noun : many}`;
};
/** Splits a list at separators, except inside parentheses: "AWS (EC2, S3)". */
export function splitList(text: string, separator = /[,\n]/): string[] {
  const parts = [''];
  let depth = 0;
  for (const char of text) {
    if (char === '(') depth++;
    if (char === ')') depth = Math.max(0, depth - 1);
    if (!depth && separator.test(char)) parts.push('');
    else parts[parts.length - 1] += char;
  }
  return parts.map((part) => part.trim()).filter(Boolean);
}
/** Link text without the parts that only matter to a browser. */
export const displayUrl = (url: string) =>
  url
    .trim()
    .replace(/^(https?:\/\/|mailto:)/i, '')
    .replace(/^www\./i, '')
    .replace(/\/$/, '');
/** A safe absolute link, or null for text that is not a web address. */
export function hrefOf(url: string): string | null {
  const text = url.trim();
  if (!text || /\s/.test(text)) return null;
  if (/^[^@/]+@[^@/]+\.[a-z]{2,}$/i.test(text)) return `mailto:${text}`;
  if (/^https?:\/\//i.test(text)) return text;
  return /^[\w-]+(\.[\w-]+)+([/?#].*)?$/.test(text) ? `https://${text}` : null;
}
