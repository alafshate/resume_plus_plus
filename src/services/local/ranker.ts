// Keyword relevance: counts terms a posting and an entry share. Deterministic,
// local, and explainable; it does not understand meaning.
import type { Fields } from '../../lib/types';
import type { Candidate, JobPosting, JobTerm, RankedEntry, Ranking, RelevanceRanker } from '../contracts';

const ALIASES: Record<string, string> = {
  js: 'javascript',
  ts: 'typescript',
  reactjs: 'react',
  'react.js': 'react',
  vuejs: 'vue',
  'vue.js': 'vue',
  nodejs: 'node',
  'node.js': 'node',
  golang: 'go',
  k8s: 'kubernetes',
  postgres: 'postgresql',
  csharp: 'c#',
  cpp: 'c++',
  restful: 'rest',
  apis: 'api',
};
const STOP = new Set(
  `a about above across beyond after all also am an and any are as at be been being both but by can could day days do does
  each etc every for from full get give good great had has have he her here him his how i if in including into is it its
  job just keep know like ll make many may more most much must my need new no non not of off on one only or other our
  out over own part per plus re role s same she should so some such than that the their them then there these they
  this those through time to too under up us use used using ve very via want was way we well were what when where
  which while who why will with within without would year years you your
  ability able accommodation applicant applicants applicat apply background based benefit benefits candidate
  candidates career collaborate collaborative committed company compensation competitive culture demonstrate
  desired diverse diversity employee employer employment ensure environment equal equity excellent exciting
  experience experienced familiar familiarity fast help hire hiring hybrid ideal include includes inclusive
  individual industry insurance interview join knowledge level location look looking minimum mission motivate
  nice office offer onsite opportunity opportunities paced paid passion passionate people perform perk person
  plan please position posting preferred prefer proficiency proficient proven provide qualification qualified
  qualifications range related relevant remote require required requirement requirements responsibility
  responsibilities responsible salary seek seeking self skill skills solid status strong succeed success successful
  support team teams thrive together understand understanding vacation value values work working world bonus
  ideally high quality key drive various multiple variety member members build building`
    .split(/\s+/)
    .map(stem),
);

/** Folds plural and verb endings so "testing", "tests", and "tested" match. */
function stem(word: string): string {
  if (word.length <= 3 || /[^a-z]/.test(word)) return word;
  let root = word.replace(/ies$/, 'y');
  if (root === word) root = word.replace(/(?<=.{4})(ing|ed)$/, '');
  if (root === word) root = word.replace(/(?<!s)s$/, '');
  return root.length > 4 ? root.replace(/e$/, '') : root;
}
interface Token {
  key: string;
  raw: string;
}
export function tokenize(text: string): Token[] {
  const found = text.normalize('NFKC').match(/[\p{L}\p{N}][\p{L}\p{N}+#./-]*/gu) || [];
  return found.flatMap((match) => {
    const word = match.replace(/[./-]+$/, '');
    // "React/Vue" is two terms, while "CI/CD" and "A/B" are one.
    const parts = /[/]/.test(word) && !/^(\w{1,2}\/\w{1,2}|tcp\/ip)$/i.test(word) ? word.split('/') : [word];
    return parts.filter(Boolean).map((raw) => {
      const lower = raw.toLowerCase();
      return { key: stem(ALIASES[lower] ?? lower), raw };
    });
  });
}
const phraseKey = (text: string) => tokenize(text).map((t) => t.key).join(' ');
const technical = (raw: string, sentenceStart: boolean) =>
  /[+#\d]|\w\.\w|\p{Ll}\p{Lu}|^\p{Lu}{2,}s?$/u.test(raw) || (!sentenceStart && /^\p{Lu}/u.test(raw));

/** Terms worth matching, strongest first. */
export function jobTerms(job: JobPosting, candidates: Candidate[]): JobTerm[] {
  const text = `${job.title}\n${job.description}`;
  const tokens = tokenize(text);
  const keys = ` ${tokens.map((t) => t.key).join(' ')} `;
  // Short names such as "Go" and "R" must be written exactly, and not as the
  // first word of a sentence, unless they stand in a list.
  const written = (label: string, key: string) =>
    label.length > 2 ||
    tokens.some((t) => t.key === key && t.raw.length > 2) ||
    (/^\w+$/.test(label) &&
      new RegExp(`(?<=[^.!?:\\s]\\s+|[(/,])${label}\\b|\\b${label}(?=\\s*[,/;)]|\\s*$)`, 'm').test(text));
  const terms = new Map<string, JobTerm>();

  // The user's own skills are the most dependable vocabulary, and may be phrases.
  for (const { kind, fields } of candidates) {
    const skills = kind === 'skills' ? fields.skills : kind === 'projects' ? fields.details.split(/[,;|]/) : [];
    for (const label of skills.map((s) => s.trim())) {
      const key = phraseKey(label);
      if (key && !STOP.has(key) && !terms.has(key) && keys.includes(` ${key} `) && written(label, key))
        terms.set(key, { key, label, weight: 3 });
    }
  }
  const counts = new Map<string, { label: string; count: number; technical: boolean }>();
  for (const line of text.split(/\n|(?<=[.!?:])\s+/))
    tokenize(line).forEach(({ key, raw }, index) => {
      const isTechnical = technical(raw, index === 0);
      if (STOP.has(key) || /^\d+[\d.+-]*$/.test(raw) || (key.length <= 2 && !isTechnical)) return;
      const seen = counts.get(key);
      if (!seen) counts.set(key, { label: raw, count: 1, technical: isTechnical });
      else {
        seen.count++;
        if (isTechnical && !seen.technical) Object.assign(seen, { label: raw, technical: true });
      }
    });
  const phrases = [...terms.keys()].filter((key) => key.includes(' ')).map((key) => ` ${key} `);
  const words = [...counts]
    .filter(([key]) => !terms.has(key) && !phrases.some((p) => p.includes(` ${key} `)))
    .map(([key, w]) => ({ key, label: w.label, weight: (1 + Math.log2(w.count)) * (w.technical ? 1.5 : 0.6) }))
    .sort((a, b) => b.weight - a.weight);
  return [...terms.values(), ...words].slice(0, 40);
}

function matches(text: string, terms: JobTerm[]): JobTerm[] {
  const keys = ` ${phraseKey(text)} `;
  return terms.filter((term) => keys.includes(` ${term.key} `));
}
const weigh = (terms: JobTerm[]) => terms.reduce((sum, term) => sum + term.weight, 0);
const allText = (f: Fields) => [f.title, f.organization, f.details, ...f.bullets, ...f.skills].join('\n');

export const keywordRanker: RelevanceRanker = {
  info: {
    name: 'Keyword match',
    description: 'Compares the words in a posting with your entries. Runs on this computer.',
    engine: 'rules',
    available: true,
  },
  async rank(job, candidates): Promise<Ranking> {
    const terms = jobTerms(job, candidates);
    const raw = candidates.map(({ id, fields }) => {
      const found = matches(allText(fields), terms);
      return {
        id,
        terms: found.sort((a, b) => b.weight - a.weight).map((t) => t.label),
        // A match in the title says more about an entry than one in its details.
        score: weigh(found) + weigh(matches(fields.title, terms)) * 0.5,
        bullets: fields.bullets.map((bullet) => weigh(matches(bullet, terms))),
        skills: fields.skills.map((skill) => weigh(matches(skill, terms))),
      };
    });
    const top = Math.max(...raw.map((r) => r.score), 0) || 1;
    const topBullet = Math.max(...raw.flatMap((r) => r.bullets), 0) || 1;
    return {
      terms,
      entries: new Map<string, RankedEntry>(
        raw.map((r) => [
          r.id,
          { ...r, score: r.score / top, bullets: r.bullets.map((b) => b / topBullet) },
        ]),
      ),
    };
  },
};
