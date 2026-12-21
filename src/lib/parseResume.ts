// Rule-based resume parsing. It recognizes common headings, date ranges, and
// contact details; it does not interpret meaning, so imports are always reviewed.
import type { DocumentLine, Fields, Profile, SectionKind } from './types';
import type { ExtractedResume, ExtractedSection } from './importPlan';
import { KINDS, canonicalDate, cleanFields, displayUrl, emptyFields, splitList } from './sections';

type HeadingKind = SectionKind | 'summary';
const HEADINGS: [HeadingKind, RegExp][] = [
  ['summary', /^((professional|career|executive|personal) )?(summary|profile|objective|overview|statement)$|^about( me)?$/],
  ['volunteering', /^(volunteer(ing)?|community)( (work|experience|service|involvement|engagement|activities))?( and .+)?$/],
  ['projects', /^((personal|academic|selected|key|technical|side|relevant|notable|software|recent) )*projects?( experience| work)?$/],
  ['experience', /^((work|professional|relevant|employment|industry|career|technical|other|additional) )*(experiences?|employment|internships?|history)( history| and .+)?$/],
  ['education', /^(education|academic (background|history|qualifications))( and .+)?$/],
  ['skills', /^((technical|core|key|professional|relevant|additional|soft) )*(skills?|competenc(y|ies)|technologies|proficiencies|expertise|toolkit)( and .+| summary)?$/],
  ['certifications', /^((professional|relevant) )?(licen[cs]es?|certifications?|certificates|credentials|courses)( and .+)?$/],
  ['custom', /^((relevant|selected|professional) )*(awards?|hono(u)?rs|achievements|accomplishments|publications?|presentations|patents|research( experience)?|languages|interests|hobbies|activities|extracurriculars?( activities)?|leadership( experience)?|affiliations|memberships|coursework|training|conferences|references)( and .+)?$/],
];
const headingKind = (text: string): HeadingKind | null => {
  let name = text.toLowerCase().replace(/&|\//g, ' and ').replace(/[^\p{L}\s]/gu, ' ').trim();
  // Undo letter spacing, as in "E X P E R I E N C E".
  if (/^(\p{L}\s)+\p{L}$/u.test(name)) name = name.replace(/\s/g, '');
  name = name.replace(/\s+/g, ' ');
  return name.length > 60 ? null : (HEADINGS.find(([, pattern]) => pattern.test(name))?.[0] ?? null);
};

const MONTH =
  '(?:jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\\.?';
const YEAR = "(?:19|20)\\d{2}(?!\\d)";
const DATE = `(?:${MONTH},?\\s+${YEAR}|(?:0?[1-9]|1[0-2])/${YEAR}|(?:spring|summer|fall|autumn|winter)\\s+${YEAR}|${YEAR}-(?:0[1-9]|1[0-2])|${YEAR})`;
const TO = '\\s*(?:-|–|—|\\bto\\b|\\buntil\\b)\\s*';
const RANGE = new RegExp(`\\b(${DATE})${TO}((?:expected\\s+)?${DATE}|present|current|now|ongoing|today)\\b`, 'i');
const SHARED_YEAR = new RegExp(`\\b(${MONTH})${TO}(${MONTH}),?\\s+(${YEAR})`, 'i');
const EXPECTED = new RegExp(`\\b((?:expected|anticipated|graduating)(?:\\s+graduation)?:?)\\s+(${DATE})`, 'i');
const EXPIRES = new RegExp(`(${DATE})?,?\\s*\\bexpires:?\\s+(${DATE})`, 'i');
// A lone date counts only at the end of a column, not inside a sentence.
const SINGLE = new RegExp(`(?:^|[\\s,(|–—-])(${DATE})\\)?\\s*$`, 'i');

interface Dated {
  start: string;
  end: string;
  rest: string;
}
export function takeDates(text: string): Dated | null {
  const cut = (match: RegExpMatchArray, start: string, end: string): Dated => ({
    start: canonicalDate(start || ''),
    end: canonicalDate(end || ''),
    rest: (text.slice(0, match.index) + '\t' + text.slice(match.index! + match[0].length))
      .replace(/\(\s*\)|\[\s*\]/g, '')
      .replace(/\(\s*\t\s*\)/g, '\t')
      .replace(/[\s,|–—-]*\t[\s,|–—-]*/g, '\t')
      .replace(/^\t+|\t+$/g, '')
      .trim(),
  });
  const expires = text.match(EXPIRES);
  if (expires) return cut(expires, expires[1], expires[2]);
  const range = text.match(RANGE);
  if (range) return cut(range, range[1], range[2]);
  const shared = text.match(SHARED_YEAR);
  if (shared) return cut(shared, `${shared[1]} ${shared[3]}`, `${shared[2]} ${shared[3]}`);
  const expected = text.match(EXPECTED);
  if (expected) return cut(expected, '', `Expected ${expected[2]}`);
  for (const column of text.split('\t').reverse()) {
    const single = column.match(SINGLE);
    if (single) {
      const at = text.lastIndexOf(single[0]);
      return cut(Object.assign([single[0]], { index: at }) as unknown as RegExpMatchArray, '', single[1]);
    }
  }
  return null;
}

const EMAIL = /[\w.+-]+@[\w-]+(?:\.[\w-]+)+/;
const PHONE = /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\d)|\+\d[\d\s().-]{7,}\d/;
const URL =
  /(?:https?:\/\/)?(?:[\w-]+\.)+(?:com|org|net|io|dev|me|app|ai|co|ca|uk|de|fr|in|au|edu|gov|info|tech|xyz|site|page|link|us|eu)(?:\/[^\s|,;)\]]*)?(?![\w.])/i;
const ROLE =
  /\b(engineer|developer|manager|intern|internship|analyst|designer|consultant|director|lead|leader|specialist|assistant|associate|coordinator|administrator|architect|scientist|researcher|technician|representative|supervisor|officer|head|founder|president|teacher|instructor|tutor|mentor|volunteer|captain|programmer|tester|cashier|server|clerk|accountant|nurse|writer|editor|producer|strategist|advisor|adviser|ambassador|organizer|member|fellow|co-op|vp|ceo|cto)\b/i;
const SCHOOL = /\b(university|universit[éàa]|college|institute|school|academy|polytechnic|universidad|bootcamp)\b/i;
const DEGREE =
  /\b(bachelor'?s?|master'?s?|doctor(ate)?|associate'?s? (of|degree)|diploma|certificate|degree|ph\.?d|b\.?\s?s\.?c?|b\.?\s?a\.?|m\.?\s?s\.?c?|m\.?\s?a\.?|b\.?\s?eng|m\.?\s?eng|b\.?a\.?sc|mba|honou?rs|major|minor)\b/i;
const COMPANY = /\b(inc|llc|ltd|limited|corp|corporation|company|gmbh|plc)\b\.?/i;
// Listed, because a bare "MA" or "BS" would otherwise pass for a degree.
const REGION =
  'A[BCKLRZ]|C[AOT]|D[CE]|FL|GA|HI|I[ADLN]|K[SY]|LA|M[ABDEINOST]|N[BCDEHJLMSTUVY]|O[HKNR]|P[AER]|QC|RI|S[CDK]|T[NX]|UT|V[AT]|W[AIVY]|YT|NSW|QLD|VIC|TAS|UK|USA?|UAE';
const ANYWHERE = /^(remote|hybrid|on-?site)$/i;
const PLACE = new RegExp(
  `^(\\p{Lu}[\\p{L}.' -]+),\\s*(${REGION}|\\p{Lu}\\p{Ll}[\\p{L}. ]+)(,\\s*\\p{Lu}[\\p{L}. ]+)?(\\s*\\(([Rr]emote|[Hh]ybrid|[Oo]n-?[Ss]ite)\\))?$`,
  'u',
);
const TRAILING_PLACE = new RegExp(`,\\s*(\\p{Lu}[\\p{L}.' -]+,\\s*(?:${REGION}))$`, 'u');
const isPlace = (text: string) => {
  if (ANYWHERE.test(text)) return true;
  const place = text.length <= 60 ? text.match(PLACE) : null;
  const named = place && new RegExp(`^(${REGION})$`).test(place[2]) ? place[1] : text;
  return !!place && ![ROLE, SCHOOL, DEGREE, COMPANY].some((pattern) => pattern.test(named));
};

const MARKER = /^\s*(?:[•●▪■◦∙·‣⁃➢►▸✓*\uF0B7\uF0A7\uF0D8]|[-–—](?=\s)|o(?=\s+\p{Lu}))\s*/u;
const bulletText = (line: DocumentLine) =>
  line.bullet || MARKER.test(line.text) ? line.text.replace(MARKER, '').trim() : null;
/** Joins a wrapped line to the previous one, keeping words split at a hyphen. */
const joinWrapped = (before: string, after: string) =>
  /\p{L}-$/u.test(before) && /^\p{Ll}/u.test(after) ? before + after : `${before} ${after}`;
// Also trims brackets left open or closed where a link or date was taken out.
const columns = (text: string) =>
  text
    .split(/\t|\s+[|•·–—]\s+|\s+-\s+/)
    .map((part) => part.trim().replace(/^[|,•·–—)\]-]+\s*|\s*[|,•·–—([-]+$/g, ''))
    .filter(Boolean);

export function parseResume(input: DocumentLine[]): ExtractedResume {
  const lines = input
    .map((line) => ({ ...line, text: line.text.replace(/[ \u00a0]+/g, ' ').trim() }))
    .filter((line) => line.text && !/^page \d+( of \d+)?$/i.test(line.text));
  const isCaps = (text: string) => /\p{Lu}/u.test(text) && text === text.toUpperCase();
  const known = (line: DocumentLine) =>
    bulletText(line) === null && !line.text.includes('\t') ? headingKind(line.text) : null;
  // Other headings are recognized by looking like the ones already known.
  const sizes = lines.map((l) => l.size).sort((a, b) => a - b);
  const bodySize = sizes[Math.floor(sizes.length / 2)] || 0;
  const look = (line: DocumentLine) =>
    line.heading || isCaps(line.text) || line.size > bodySize + 0.5
      ? [Math.round(line.size * 2), line.bold, line.heading, isCaps(line.text)].join()
      : '';
  const looks = new Set(lines.filter(known).map(look).filter(Boolean));
  const headingOf = (line: DocumentLine, index: number): HeadingKind | null => {
    const kind = known(line);
    if (kind) return kind;
    const similar =
      index > 0 && looks.has(look(line)) && !/[\d\t@,.:]/.test(line.text) &&
      line.text.length <= 45 && line.text.split(' ').length <= 5 && bulletText(line) === null;
    return similar ? 'custom' : null;
  };

  const blocks: { kind: HeadingKind | 'header'; title: string; lines: DocumentLine[] }[] = [
    { kind: 'header', title: '', lines: [] },
  ];
  const firstKnown = lines.findIndex((line) => known(line));
  lines.forEach((line, index) => {
    const current = blocks[blocks.length - 1];
    // Unfamiliar headings above the first known one are the person's name.
    const kind = firstKnown < 0 || index < firstKnown ? null : headingOf(line, index);
    const inline = line.text.match(/^([\p{L}\s&]{4,30}):\s*(\S.*)$/u);
    if (kind) blocks.push({ kind, title: titleCase(line.text), lines: [] });
    else if (inline && current.kind !== 'skills' && headingKind(inline[1]) === 'skills')
      blocks.push({ kind: 'skills', title: titleCase(inline[1]), lines: [{ ...line, text: inline[2] }] });
    else current.lines.push(line);
  });

  const profile = parseHeader(blocks[0].lines);
  // Columns are told apart by their left edge, and share a right edge.
  const left = (block: { lines: DocumentLine[] }) => Math.min(...block.lines.map((l) => l.indent));
  const right = (block: { lines: DocumentLine[] }) =>
    Math.max(
      ...blocks.filter((b) => Math.abs(left(b) - left(block)) < 20).flatMap((b) => b.lines.map((l) => l.end)),
    );
  const sections: ExtractedSection[] = [];
  for (const block of blocks.slice(1)) {
    if (block.kind === 'summary') {
      const text = block.lines.reduce((all, l) => joinWrapped(all, bulletText(l) ?? l.text), '');
      profile.summary = [profile.summary, text.replace(/\s+/g, ' ').trim()].filter(Boolean).join(' ').slice(0, 3000);
      continue;
    }
    if (block.kind === 'header') continue;
    const kind = block.kind;
    const entries = (
      kind === 'skills'
        ? parseSkills(block.lines)
        : kind === 'certifications'
          ? parseCertifications(block.lines)
          : parseEntries(kind, block.title, block.lines, left(block), right(block))
    )
      .map((entry) => cleanFields({ ...entry, title: entry.title.slice(0, 300) }))
      .filter((entry) => entry.title);
    if (!entries.length) continue;
    const title = kind === 'custom' ? block.title : KINDS[kind].label;
    const same = sections.find((s) => s.kind === kind && s.title === title);
    if (same) same.entries.push(...entries);
    else sections.push({ kind, title, entries });
  }
  return { profile, sections };
}

const titleCase = (text: string) => {
  const name = text.replace(/[:\s]+$/, '').slice(0, 100);
  return name === name.toUpperCase()
    ? name.toLowerCase().replace(/(^|[\s/&-])\p{L}/gu, (c) => c.toUpperCase())
    : name;
};

function parseHeader(lines: DocumentLine[]): Profile {
  const profile: Profile = {
    fullName: '', headline: '', email: '', phone: '', location: '', links: [], summary: '',
  };
  const addLink = (url: string) => {
    const key = displayUrl(url).toLowerCase();
    if (key && !profile.links.some((l) => displayUrl(l).toLowerCase() === key)) profile.links.push(url);
  };
  const top = lines.slice(0, 5).filter((l) => !EMAIL.test(l.text) && !PHONE.test(l.text));
  const name = top.reduce<DocumentLine | null>((best, l) => (!best || l.size > best.size ? l : best), null);
  const rest: string[] = [];
  for (const line of lines) {
    let text = line.text;
    const take = (pattern: RegExp) => {
      const found = text.match(pattern)?.[0] ?? '';
      if (found) text = text.replace(found, '\t');
      return found;
    };
    const email = take(EMAIL);
    profile.email ||= email;
    for (const link of line.links) {
      if (/^mailto:/i.test(link)) profile.email ||= link.slice(7).split('?')[0];
      else if (/^https?:/i.test(link)) addLink(link);
    }
    for (let url = take(URL); url; url = take(URL)) addLink(url);
    const phone = take(PHONE);
    profile.phone ||= phone.trim();
    if (line === name) {
      profile.fullName = columns(text)[0] ?? '';
      continue;
    }
    for (const part of columns(text)) {
      const value = part.replace(/^(email|e-mail|phone|tel|mobile|cell|address|location|linkedin|github|website|portfolio)\s*:?\s*/i, '').trim();
      if (!value) continue;
      if (!profile.location && isPlace(value)) profile.location = value;
      else if (value.length > 2) rest.push(value);
    }
  }
  const long = rest.filter((text) => text.length > 90);
  profile.headline = (rest.find((text) => text.length <= 90) ?? '').slice(0, 200);
  profile.summary = long.join(' ').slice(0, 3000);
  profile.links = profile.links.slice(0, 12);
  return profile;
}

const skillsIn = (text: string) =>
  splitList(text, /[,;|•·\t]/)
    .map((skill) => skill.replace(/^and\s+|\.$/g, '').slice(0, 120))
    .filter(Boolean);
function parseSkills(lines: DocumentLine[]): Fields[] {
  const groups: { title: string; text: string; width: number }[] = [];
  for (const line of lines) {
    const text = bulletText(line) ?? line.text;
    const label = text.match(/^([^:,]{2,60}):\s*(.*)$/);
    const last = groups[groups.length - 1];
    if (label) groups.push({ title: label[1].trim(), text: label[2], width: text.length });
    else if (!last) groups.push({ title: 'Skills', text, width: text.length });
    else {
      // Only a full-width line can have wrapped in the middle of a skill.
      const wrapped = line.indent > 0 && last.width >= 60 && bulletText(line) === null;
      last.text = wrapped ? joinWrapped(last.text, text) : `${last.text}, ${text}`;
      last.width = text.length;
    }
  }
  return groups
    .map((g) => ({ ...emptyFields(), title: g.title, skills: skillsIn(g.text) }))
    .filter((g) => g.skills.length);
}

function parseCertifications(lines: DocumentLine[]): Fields[] {
  return lines.map((line) => {
    const entry = emptyFields();
    let text = bulletText(line) ?? line.text;
    const dated = takeDates(text);
    if (dated) {
      text = dated.rest;
      // A single date is when the certificate was issued.
      [entry.startDate, entry.endDate] = dated.start || !dated.end || /expires/i.test(line.text)
        ? [dated.start, dated.end]
        : [dated.end, ''];
    }
    entry.url = text.match(URL)?.[0] ?? line.links.find((l) => /^https?:/i.test(l)) ?? '';
    if (entry.url) text = text.replace(entry.url, '\t');
    let parts = columns(text);
    if (parts.length === 1) {
      const comma = parts[0].lastIndexOf(', ');
      if (comma > 0) parts = [parts[0].slice(0, comma), parts[0].slice(comma + 2)];
    }
    entry.title = parts[0] ?? '';
    entry.organization = (parts[1] ?? '').replace(/^(issued )?by\s+/i, '');
    return entry;
  });
}

function parseEntries(kind: SectionKind, title: string, lines: DocumentLine[], left: number, right: number): Fields[] {
  interface Group {
    header: DocumentLine[];
    bullets: string[];
    dated: boolean;
    /** Left edge of the last bullet marker, or -1 inside a paragraph. */
    marker: number;
    /** Whether its bullets were recognized by indentation alone. */
    drawn: boolean;
  }
  const groups: Group[] = [];
  const start = (): Group => {
    groups.push({ header: [], bullets: [], dated: false, marker: -1, drawn: false });
    return groups[groups.length - 1];
  };
  let previous: DocumentLine | null = null;
  for (const line of lines) {
    const before = previous;
    previous = line;
    const last = groups.at(-1);
    let bullet = bulletText(line);
    // Some PDFs draw list markers as shapes, leaving only the indentation.
    const indented = line.indent > left + 8 && !line.bold && !line.text.includes('\t') && !takeDates(line.text);
    if (bullet === null && indented && last) {
      const word = (line.text.split(' ')[0].length + 1) * ((line.end - line.indent) / line.text.length);
      const wrapped = before && Math.abs(before.indent - line.indent) < 2 && before.end + word > right;
      const isText = last.bullets.length > 0 && last.marker >= 0 && !last.drawn && line.indent > last.marker + 3;
      if (!isText && !(wrapped && last.bullets.length)) {
        bullet = line.text;
        last.drawn = true;
      } else if (last.drawn) {
        const i = last.bullets.length - 1;
        last.bullets[i] = joinWrapped(last.bullets[i], line.text);
        continue;
      }
    }
    if (bullet !== null) {
      const group = last ?? start();
      if (bullet) group.bullets.push(bullet);
      group.marker = line.indent;
      continue;
    }
    let group = last;
    const dated = !!takeDates(line.text);
    if (last?.bullets.length) {
      const wrapped = line.indent
        ? line.indent > last.marker + 3 && last.marker >= 0
        : /^\p{Ll}/u.test(line.text);
      const paragraph = last.marker < 0 && !line.bold;
      if (!dated && !line.text.includes('\t') && (wrapped || paragraph)) {
        const i = last.bullets.length - 1;
        last.bullets[i] = joinWrapped(last.bullets[i], line.text);
        continue;
      }
      group = start();
    } else if (last && last.dated && (dated || (line.bold && last.header[0].bold) || last.header.length >= 4)) group = start();
    else if (last?.header.length && !dated && !line.bold && line.text.length > 85) {
      // A long line under the header starts a description paragraph.
      last.bullets.push(line.text);
      last.marker = -1;
      continue;
    } else if (!last || (kind === 'custom' && !last.dated && !dated && !line.bold)) group = start();
    group ??= start();
    group.header.push(line);
    group.dated ||= dated;
  }
  return groups.flatMap((g) => {
    if (g.header.length) return [parseEntryHeader(kind, g.header, g.bullets)];
    // A section of plain bullets, such as awards, has one entry per bullet.
    if (kind === 'custom') return g.bullets.map((text) => ({ ...emptyFields(), ...datedTitle(text) }));
    return [{ ...emptyFields(), title, bullets: g.bullets }];
  });
}
function datedTitle(text: string): Partial<Fields> {
  const dated = takeDates(text);
  return dated?.rest
    ? { title: dated.rest.replace(/\t/g, ' '), startDate: dated.start, endDate: dated.end }
    : { title: text };
}

function parseEntryHeader(kind: SectionKind, header: DocumentLine[], bullets: string[]): Fields {
  const entry: Fields = { ...emptyFields(), bullets };
  let parts: string[] = [];
  for (const line of header) {
    let text = line.text;
    const dated = entry.startDate || entry.endDate ? null : takeDates(text);
    if (dated) {
      [entry.startDate, entry.endDate, text] = [dated.start, dated.end, dated.rest];
    }
    const url = text.match(URL)?.[0];
    // "Node.js" and "ASP.NET" are technologies, not addresses.
    if (url && (/\//.test(url) || line.links.length || columns(text).includes(url))) {
      entry.url ||= url;
      text = text.replace(url, '\t');
    } else entry.url ||= line.links.find((l) => /^https?:/i.test(l)) ?? '';
    for (let part of columns(text)) {
      const trailing = part.match(TRAILING_PLACE);
      if (!entry.location && trailing && !isPlace(part) && trailing[1].length <= 40) {
        entry.location = trailing[1];
        part = part.slice(0, trailing.index);
      }
      // In a project, "React, Rust, SQLite" is a list of tools, not a place.
      const place = isPlace(part) && (kind !== 'projects' || /^\w+$|, \p{Lu}{2}$/u.test(part));
      if (!entry.location && parts.length && place) entry.location = part;
      else parts.push(part);
    }
  }
  const pull = (pattern: RegExp, skip?: RegExp) => {
    const index = parts.findIndex((p) => pattern.test(p) && !skip?.test(p));
    return index < 0 ? '' : parts.splice(index, 1)[0];
  };
  if (kind === 'education') {
    parts = parts.flatMap((part) => {
      const at = part.search(/,\s+/);
      const [a, b] = at > 0 ? [part.slice(0, at), part.slice(at).replace(/^,\s+/, '')] : [part, ''];
      const split = (SCHOOL.test(a) && DEGREE.test(b)) || (DEGREE.test(a) && SCHOOL.test(b) && !SCHOOL.test(a));
      return split ? [a, b] : [part];
    });
    entry.organization = pull(SCHOOL, /\b(gpa|dean)/i);
    entry.title = pull(DEGREE, /\b(gpa|dean|coursework)/i) || parts.shift() || '';
    if (!entry.title) [entry.title, entry.organization] = [entry.organization, ''];
    entry.organization ||= parts.shift() ?? '';
    const grade = entry.title.match(/[,;(\s]+(c?gpa\b.*?)\)?$/i);
    if (grade) {
      entry.title = entry.title.slice(0, grade.index);
      parts.unshift(grade[1]);
    }
    entry.details = parts.join(' | ');
    return entry;
  }
  if (kind === 'projects') {
    entry.title = parts.shift() ?? '';
    const stack = entry.title.match(/^(.+?)\s*[([]([^)\]]+,[^)\]]+)[)\]]$/);
    if (stack) [entry.title, entry.details] = [stack[1], stack[2]];
    const listed = parts.findIndex((p) => p.includes(','));
    if (!entry.details && parts.length) entry.details = parts.splice(Math.max(0, listed), 1)[0];
    entry.organization = parts.shift() ?? '';
    if (parts.length) entry.bullets = [...parts, ...bullets];
    return entry;
  }
  if (parts.length === 1) {
    const split = parts[0].match(/^(.+?)(?:,\s+|\s+at\s+|\s+@\s+)(.+)$/);
    if (split && ROLE.test(split[1]) !== ROLE.test(split[2])) parts = [split[1], split[2]];
  }
  if (parts.length > 1 && ROLE.test(parts[1]) && !ROLE.test(parts[0])) parts.splice(0, 2, parts[1], parts[0]);
  [entry.title = '', entry.organization = ''] = parts;
  entry.details = parts.slice(2).join(' | ');
  return entry;
}
