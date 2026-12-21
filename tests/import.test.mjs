import { test } from 'node:test';
import assert from 'node:assert/strict';
import { duplicateScore, mergeFields, normalize } from '../src/lib/duplicates.ts';
import { applyImport, conflictTarget, overwrites, planImport, toDrafts } from '../src/lib/importPlan.ts';
import { allEntries } from '../src/lib/resume.ts';
import { entry, library, profile, section } from './helpers.mjs';

const drafts = (source, kind, entries, title = kind) =>
  toDrafts(source, { profile: profile(), sections: [{ kind, title, entries: entries.map(({ id, ...fields }) => fields) }] });
const isDuplicate = (kind, a, b) => duplicateScore(kind, entry('a', a), entry('b', b)) > 0;

test('titles are compared without case, accents, punctuation, or abbreviations', () => {
  assert.equal(normalize('Sr. Software Eng. (Résumé)'), 'senior software engineer resume');
  assert.equal(normalize('C++ & Node.js'), 'c++ nodejs');
  assert.equal(normalize('B.Sc. in Computer Science'), normalize('Bachelor of Science, Computer Science'));
});
test('duplicates use title, organization, and dates together', () => {
  const job = { title: 'Software Engineer', organization: 'Acme Inc.', startDate: '2022-01' };
  assert.ok(isDuplicate('experience', job, { ...job, title: 'software engineer', organization: 'ACME' }));
  assert.ok(isDuplicate('experience', job, { ...job, title: 'Backend Developer', startDate: 'Feb 2022' }), 'reworded title');
  assert.ok(!isDuplicate('experience', job, { ...job, title: 'Senior Software Engineer', startDate: '2024-01' }), 'promotion');
  assert.ok(!isDuplicate('experience', job, { ...job, organization: 'Globex' }), 'other employer');
  assert.ok(isDuplicate('projects', { title: 'Resume Builder' }, { title: 'Resume Builder – AI edition' }));
  assert.ok(!isDuplicate('projects', { title: 'Chat App' }, { title: 'Chess Engine' }));
  assert.ok(isDuplicate('education', { title: 'BSc Computer Science', organization: 'University of Toronto' }, { title: 'Bachelor of Science in Computer Science', organization: 'Univ. of Toronto' }));
});
test('new entries merge, repeated ones are skipped, and differing ones conflict', () => {
  const lib = library([section('experience', [entry('job', { title: 'Engineer', organization: 'Acme', bullets: ['Built it', 'Ran it'] })])]);
  const plan = planImport(lib, drafts('a.pdf', 'experience', [
    entry('', { title: 'ENGINEER', organization: 'Acme', bullets: ['built it.'] }),
    entry('', { title: 'Engineer', organization: 'Acme', bullets: ['Built it', 'Sold it'] }),
    entry('', { title: 'Baker', organization: 'Globex' }),
  ]), []);
  assert.equal(plan.unchanged.length, 1);
  assert.deepEqual(plan.additions.map((a) => a.fields.title), ['Baker']);
  assert.deepEqual(plan.conflicts.map((c) => c.targetId), ['job']);
});
test('nothing is overwritten without a decision', () => {
  const lib = library([section('experience', [entry('job', { title: 'Engineer', organization: 'Acme', bullets: ['Mine'] })])], { fullName: 'Ada', phone: '416-555-0100' });
  const plan = planImport(lib, drafts('a.pdf', 'experience', [entry('', { title: 'Engineer', organization: 'Acme', bullets: ['Theirs'] })]), [
    { source: 'a.pdf', profile: profile({ fullName: 'Ada E.', phone: '(416) 555-0100', email: 'ada@example.com' }) },
  ]);
  const [conflict] = plan.conflicts;
  const result = (resolution, choices) => applyImport(lib, plan, resolution ? { [conflict.id]: resolution } : {}, choices);
  const jobs = (l) => l.sections[0].entries.map((e) => e.bullets.join());
  assert.deepEqual(jobs(result()), ['Mine']);
  assert.deepEqual(jobs(result({ action: 'existing' })), ['Mine']);
  assert.deepEqual(jobs(result({ action: 'imported' })), ['Theirs']);
  assert.deepEqual(jobs(result({ action: 'both' })), ['Mine', 'Theirs']);
  const merged = mergeFields(lib.sections[0].entries[0], conflict.draft.fields);
  assert.deepEqual(jobs(result({ action: 'merge', fields: merged })), ['Mine,Theirs']);
  assert.equal(result({ action: 'imported' }).sections[0].entries[0].id, 'job', 'resumes keep pointing at it');
  // Empty profile fields fill in; different ones need a choice; formatting is not a difference.
  assert.equal(result().profile.email, 'ada@example.com');
  assert.equal(result().profile.fullName, 'Ada');
  assert.deepEqual(plan.profile.conflicts.map((c) => c.field), ['fullName']);
  assert.equal(result(null, { fullName: 'Ada E.' }).profile.fullName, 'Ada E.');
  assert.deepEqual(overwrites(plan, { [conflict.id]: { action: 'imported' } }, { fullName: 'Ada E.' }), ['Name', 'Engineer']);
  assert.deepEqual(overwrites(plan, { [conflict.id]: { action: 'both' } }, {}), []);
});
test('duplicates between imported files are found too', () => {
  const lib = library([section('projects')]);
  const both = [
    ...drafts('one.pdf', 'projects', [entry('', { title: 'Solar Tracker', bullets: ['A'] })]),
    ...drafts('two.docx', 'projects', [entry('', { title: 'Solar tracker', bullets: ['B'] }), entry('', { title: 'Solar Tracker', bullets: ['A'] })]),
  ];
  const plan = planImport(lib, both, []);
  assert.equal(plan.additions.length, 1);
  assert.equal(plan.unchanged.length, 1);
  assert.equal(plan.conflicts[0].targetSource, 'one.pdf');
  const choice = { [plan.conflicts[0].id]: { action: 'imported' } };
  assert.deepEqual(applyImport(lib, plan, choice).sections[0].entries.map((e) => e.bullets), [['B']]);
  assert.deepEqual(overwrites(plan, choice, {}), [], 'nothing in the library changed');
});
test('a later conflict sees the result of an earlier decision', () => {
  const lib = library([section('projects', [entry('p', { title: 'Tracker App', bullets: ['A'] })])]);
  const plan = planImport(lib, [
    ...drafts('1.pdf', 'projects', [entry('', { title: 'Tracker App', bullets: ['B'] })]),
    ...drafts('2.pdf', 'projects', [entry('', { title: 'Tracker App', bullets: ['C'] })]),
  ], []);
  const choice = { [plan.conflicts[0].id]: { action: 'imported' } };
  assert.deepEqual(conflictTarget(lib, plan, choice, 0).bullets, ['A']);
  assert.deepEqual(conflictTarget(lib, plan, choice, 1).bullets, ['B']);
});
test('skills already anywhere in the library are not added again', () => {
  const lib = library([section('skills', [entry('lang', { title: 'Languages', skills: ['Rust', 'Go'] })])]);
  const plan = planImport(lib, drafts('a.pdf', 'skills', [
    entry('', { title: 'languages', skills: ['rust', 'Python'] }),
    entry('', { title: 'Tools', skills: ['Go', 'Docker'] }),
    entry('', { title: 'Other', skills: ['python', 'GO'] }),
  ]), []);
  const groups = applyImport(lib, plan, {}).sections[0].entries.map((e) => [e.title, e.skills.join()]);
  assert.deepEqual(groups, [['Languages', 'Rust,Go,Python'], ['Tools', 'Docker']]);
  assert.equal(plan.unchanged.length, 1);
});
test('skipped drafts are ignored and unknown sections are created once', () => {
  const lib = library([]);
  const list = drafts('a.pdf', 'custom', [entry('', { title: 'Hackathon winner' }), entry('', { title: 'Dean list' })], 'Awards');
  list[1].selected = false;
  const more = drafts('b.pdf', 'custom', [entry('', { title: 'Best paper' })], 'AWARDS');
  const [awards, ...others] = applyImport(lib, planImport(lib, [...list, ...more], []), {}).sections;
  assert.equal(others.length, 0);
  assert.deepEqual([awards.title, awards.entries.map((e) => e.title)], ['Awards', ['Hackathon winner', 'Best paper']]);
  assert.equal(allEntries(lib).size, 0);
});
