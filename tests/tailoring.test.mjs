import { test } from 'node:test';
import assert from 'node:assert/strict';
import { layoutResume, pageFit } from '../src/lib/layout.ts';
import { applyProposals } from '../src/lib/proposals.ts';
import { resolveResume, updateItem, updateResumeSection } from '../src/lib/resume.ts';
import { unsupportedClaims } from '../src/lib/facts.ts';
import { services, plannedAi } from '../src/services/registry.ts';
import { candidatesOf, coverage, fingerprint, proposeChanges } from '../src/services/tailoring.ts';
import { entry, library, measure, resumeOf, section, style } from './helpers.mjs';

const job = {
  title: 'Frontend Engineer',
  description: 'We build dashboards in React and TypeScript.\nRequirements: React, TypeScript, testing, GraphQL. Go above and beyond.',
};
const lib = () => library([
  section('experience', [
    entry('web', { title: 'Frontend Developer', organization: 'Acme', startDate: '2021', endDate: 'present', bullets: ['Built React dashboards in TypeScript', 'Organized lunches', 'Tested releases, cutting bugs 30%'] }),
    entry('cook', { title: 'Cook', organization: 'Diner', startDate: '2015', endDate: '2016', bullets: ['Cooked', 'Cleaned', 'Served'] }),
  ]),
  section('projects', [
    entry('garden', { title: 'Garden Planner', details: 'Excel' }),
    entry('charts', { title: 'React Charts', details: 'React, TypeScript', bullets: ['GraphQL dashboards'] }),
  ]),
  section('skills', [entry('langs', { title: 'Languages', skills: ['Go', 'Java', 'TypeScript', 'React'] })]),
]);
const fitOf = (l, limits = {}) => (resume) =>
  pageFit(layoutResume(resolveResume(resume, l), { ...resume.style, ...limits }, measure));
const accept = (list) => list.map((p) => ({ ...p, decision: 'accepted' }));
const shown = (resume, l, kind) =>
  resolveResume(resume, l).sections.find((s) => s.kind === kind)?.items.map((i) => i.id) ?? [];

test('ranking explains itself with shared terms', async () => {
  const l = lib();
  const ranking = await services.ranker.rank(job, candidatesOf(resumeOf(l), l));
  const score = (id) => ranking.entries.get(id).score;
  assert.ok(score('web') > score('cook') && score('charts') > score('garden'));
  assert.equal(score('garden'), 0);
  assert.ok(ranking.entries.get('charts').terms.includes('React'));
  assert.ok(!ranking.terms.some((t) => t.label.toLowerCase() === 'go'), 'the verb "go" is not the language');
  assert.ok(ranking.terms.some((t) => t.label === 'GraphQL'));
  assert.deepEqual(ranking.entries.get('web').bullets.map((b) => b > 0), [true, false, true]);
});
test('selection adds relevant entries and leads with matching skills', async () => {
  const l = lib();
  const base = updateItem(resumeOf(l), 's-projects', 'charts', (i) => ({ ...i, included: false }));
  const proposals = await proposeChanges(services, job, base, l, fitOf(l));
  assert.deepEqual(proposals.map((p) => [p.kind, p.itemId ?? p.sectionId]).sort(), [
    ['content', 'langs'], ['include', 'charts'], ['order', 's-projects'],
  ]);
  const result = applyProposals(base, l, accept(proposals));
  assert.deepEqual(shown(result, l, 'projects'), ['charts', 'garden']);
  assert.deepEqual(resolveResume(result, l).sections[2].items[0].fields.skills, ['TypeScript', 'React', 'Go', 'Java']);
  // Pending and rejected proposals change nothing.
  assert.deepEqual(resolveResume(applyProposals(base, l, proposals), l), resolveResume(base, l));
});
test('selection trims the least relevant content until the resume fits', async () => {
  const l = lib();
  l.sections[1].entries.push(...Array.from({ length: 14 }, (_, i) => entry(`misc${i}`, { title: `Hobby ${i}`, bullets: ['Unrelated work', 'More unrelated work', 'Even more'] })));
  const base = resumeOf(l);
  assert.equal(fitOf(l)(base).status, 'over');
  const result = applyProposals(base, l, accept(await proposeChanges(services, job, base, l, fitOf(l))));
  assert.equal(fitOf(l)(result).status, 'fits');
  assert.ok(shown(result, l, 'projects').includes('charts'));
  assert.deepEqual(shown(result, l, 'experience'), ['web', 'cook'], 'employment history has no gaps');
  const web = resolveResume(result, l).sections[0].items[0].fields.bullets;
  assert.ok(web.includes('Built React dashboards in TypeScript'));
  // Selection only ever shows text the user wrote.
  for (const s of resolveResume(result, l).sections)
    for (const item of s.items)
      for (const bullet of item.fields.bullets)
        assert.ok(l.sections.some((x) => x.entries.some((e) => e.id === item.id && e.bullets.includes(bullet))));
});
test('selection fits one page even from a very large library', async () => {
  const l = lib();
  const filler = (i) => entry(`more${i}`, { title: `Side project ${i}`, bullets: Array.from({ length: 6 }, (_, n) => `Unrelated detail ${n}`) });
  l.sections[1].entries.push(...Array.from({ length: 80 }, (_, i) => filler(i)));
  const base = resumeOf(l);
  assert.ok(fitOf(l)(base).pages > 10);
  let measured = 0;
  const fit = (resume) => (measured++, fitOf(l)(resume));
  const result = applyProposals(base, l, accept(await proposeChanges(services, job, base, l, fit)));
  const after = fitOf(l)(result);
  assert.equal(after.status, 'fits');
  assert.ok(after.lines < 20, `does not remove far more than needed (${after.lines} lines free)`);
  assert.ok(measured < 40, `measured ${measured} times`);
  assert.equal(shown(result, l, 'projects')[0], 'charts');
});
test('locked sections and entries never change, even if an engine tries', async () => {
  const l = lib();
  let base = updateResumeSection(resumeOf(l), 's-skills', (s) => ({ ...s, locked: true }));
  base = updateItem(base, 's-projects', 'garden', (i) => ({ ...i, locked: true }));
  const cramped = fitOf(l, { margins: { ...style.margins, bottom: 9 } });
  const proposals = await proposeChanges(services, job, base, l, cramped);
  assert.ok(!proposals.some((p) => p.sectionId === 's-skills' || p.itemId === 'garden'));
  const hostile = [
    ['exclude', 's-skills', 'langs', {}], ['content', 's-skills', 'langs', { title: 'Hacked' }],
    ['exclude', 's-projects', 'garden', {}], ['content', 's-projects', 'garden', { title: 'Hacked' }],
  ].map(([kind, sectionId, itemId, fields], i) => ({ id: `${i}`, kind, sectionId, itemId, fields, order: [], reason: '', terms: [], source: 'ai', decision: 'accepted' }));
  hostile.push({ ...hostile[0], kind: 'order', sectionId: 's-projects', itemId: null, order: ['charts', 'garden'] });
  assert.deepEqual(resolveResume(applyProposals(base, l, hostile), l), resolveResume(base, l));
});
test('an entry added to a dated section goes in date order', () => {
  const l = lib();
  l.sections[0].entries.push(entry('mid', { startDate: '2018', endDate: '2020' }));
  const base = updateItem(resumeOf(l), 's-experience', 'mid', (i) => ({ ...i, included: false }));
  const add = { id: 'p', kind: 'include', sectionId: 's-experience', itemId: 'mid', fields: {}, order: [], decision: 'accepted' };
  assert.deepEqual(shown(applyProposals(base, l, [add]), l, 'experience'), ['web', 'mid', 'cook']);
});
test('a comparison goes stale when the posting, resume, locks, or library change', () => {
  const l = lib();
  const base = resumeOf(l);
  const original = fingerprint(job, base, l);
  assert.equal(fingerprint({ ...job }, structuredClone(base), structuredClone(l)), original);
  assert.equal(fingerprint(job, { ...base, name: 'Renamed', updatedAt: 1 }, l), original);
  const edited = structuredClone(l);
  edited.sections[0].entries[0].bullets[0] += '!';
  const changed = [
    fingerprint({ ...job, description: `${job.description} Rust.` }, base, l),
    fingerprint(job, updateItem(base, 's-projects', 'charts', (i) => ({ ...i, locked: true })), l),
    fingerprint(job, base, edited),
  ];
  assert.equal(new Set([original, ...changed]).size, 4);
});
test('coverage separates matched and missing terms', async () => {
  const l = lib();
  const base = updateItem(resumeOf(l), 's-projects', 'charts', (i) => ({ ...i, included: false }));
  const ranking = await services.ranker.rank(job, candidatesOf(base, l));
  const { matched, missing } = coverage(ranking, base);
  assert.ok(matched.some((t) => t.label === 'React'));
  assert.ok(missing.some((t) => t.label === 'GraphQL'));
});
test('AI services are declared, unavailable, and never return content', async () => {
  assert.ok(plannedAi.length === 4 && plannedAi.every((s) => s.engine === 'ai' && !s.available));
  assert.equal(services.paraphraser.info.available, false);
  await assert.rejects(services.paraphraser.paraphrase({}), /not available yet/);
});
test('a future paraphraser is held to the source facts and to locks', async () => {
  const l = lib();
  const base = updateItem(resumeOf(l), 's-experience', 'cook', (i) => ({ ...i, locked: true }));
  let asked;
  const paraphraser = {
    info: { name: 'Fake', description: '', engine: 'ai', available: true },
    paraphrase: async (request) => {
      asked = request.items.map((i) => i.id);
      return [
        { id: 'web', bullets: ['Developed TypeScript dashboards with React', 'Cut bugs 30% by testing releases'], reason: 'Closer wording' },
        { id: 'charts', bullets: ['GraphQL dashboards used by 5,000 people'], reason: 'Invented figure' },
        { id: 'cook', bullets: ['Changed'], reason: 'Locked' },
      ];
    },
  };
  const proposals = await proposeChanges({ ...services, paraphraser }, job, base, l, fitOf(l));
  assert.deepEqual(asked, ['web', 'charts']);
  assert.deepEqual(proposals.filter((p) => p.source === 'ai').map((p) => p.itemId), ['web']);
});
test('unsupported figures and names are reported', () => {
  const source = ['Reduced AWS costs by 40% for 3 teams', 'Built APIs in Node.js at Acme'];
  assert.deepEqual(unsupportedClaims(source, ['Cut AWS costs 40 percent across 3 teams at Acme.']), []);
  assert.deepEqual(unsupportedClaims(source, ['Built Node.js APIs']), []);
  assert.deepEqual(unsupportedClaims(source, ['Reduced costs by 60% using Kubernetes']), ['60%', 'Kubernetes']);
  assert.deepEqual(unsupportedClaims(source, ['Saved $2M']), ['$2M']);
});
