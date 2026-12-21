import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canonicalDate, changedFields, cleanFields, formatDate, formatRange, hrefOf, plural } from '../src/lib/sections.ts';
import {
  allEntries, createResume, deleteEntry, deleteSection, duplicateResume, editItem, itemFields, moveById,
  resolveResume, uniqueName, updateItem, usedBy, withLibrary,
} from '../src/lib/resume.ts';
import { entry, library, resumeOf, section, style, workspace } from './helpers.mjs';

const lib = () => library([
  section('experience', [entry('job', { organization: 'Acme', bullets: ['One', 'Two'] }), entry('old')]),
  section('projects', [entry('app')]),
]);
const titles = (resume, l) => resolveResume(resume, l).sections.flatMap((s) => s.items.map((i) => i.fields.title));

test('dates are stored consistently and unknown text is kept', () => {
  for (const [input, output] of [
    ['Jan 2024', '2024-01'], ['september 2023', '2023-09'], ['Sept. 2023', '2023-09'], ['3/2022', '2022-03'],
    ['2024-7', '2024-07'], ['2019', '2019'], ['Current', 'present'], ['Expected 2027', 'Expected 2027'],
    ['Summer 2023', 'Summer 2023'], ['13/2022', '13/2022'], ['', ''],
  ]) assert.equal(canonicalDate(input), output, input);
  assert.equal(formatRange('2024-01', 'present'), 'Jan 2024 – Present');
  assert.equal(formatRange('2024', '2024'), '2024');
  assert.equal(formatDate('2024-05', 'long'), 'May 2024');
  assert.equal(formatDate('2024-05', 'numeric'), '05/2024');
});
test('links only become clickable when they are web or mail addresses', () => {
  assert.equal(hrefOf('github.com/ada'), 'https://github.com/ada');
  assert.equal(hrefOf('ada@example.com'), 'mailto:ada@example.com');
  for (const unsafe of ['javascript:alert(1)', 'file:///c:/x', 'not a link', '']) assert.equal(hrefOf(unsafe), null);
});
test('cleaning trims text and removes empty and repeated list items', () => {
  const clean = cleanFields(entry('x', { title: '  Dev ', bullets: [' a  b ', '', ' '], skills: ['Rust', 'rust', 'Go'] }));
  assert.equal(clean.title, 'Dev');
  assert.deepEqual(clean.bullets, ['a b']);
  assert.deepEqual(clean.skills, ['Rust', 'Go']);
  assert.equal(plural(2, 'education entry'), '2 education entries');
});
test('resume edits never change the library and follow it elsewhere', () => {
  const l = lib();
  const before = structuredClone(l);
  let resume = resumeOf(l);
  const entries = allEntries(l);
  resume = updateItem(resume, 's-experience', 'job', (i) => editItem(i, entries, { ...itemFields(i, entries), title: 'Lead' }));
  assert.deepEqual(l, before);
  assert.deepEqual(resume.sections[0].items[0].overrides, { title: 'Lead' });
  // A later library change still reaches the fields this resume did not edit.
  l.sections[0].entries[0].organization = 'Acme Labs';
  l.sections[0].entries[0].title = 'Engineer';
  const shown = resolveResume(resume, l).sections[0].items[0].fields;
  assert.equal(shown.title, 'Lead');
  assert.equal(shown.organization, 'Acme Labs');
  // Typing the library's text again removes the override.
  const reset = editItem(resume.sections[0].items[0], allEntries(l), { ...shown, title: 'Engineer' });
  assert.deepEqual(reset.overrides, {});
});
test('deleting a library entry keeps it in resumes that show it', () => {
  const l = lib();
  const shows = resumeOf(l);
  const hides = updateItem({ ...resumeOf(l), name: 'Hides' }, 's-experience', 'job', (i) => ({ ...i, included: false }));
  const w = workspace(l, [shows, hides]);
  assert.deepEqual(usedBy(w, 'job'), ['Test']);
  const next = deleteEntry(w, 's-experience', 'job');
  assert.equal(allEntries(next.library).has('job'), false);
  const kept = next.resumes[0].sections[0].items[0];
  assert.equal(kept.detached, true);
  assert.deepEqual(kept.overrides.bullets, ['One', 'Two']);
  assert.deepEqual(titles(next.resumes[0], next.library), ['job', 'old', 'app']);
  assert.deepEqual(next.resumes[1].sections[0].items.map((i) => i.id), ['old']);
});
test('deleting a library section keeps its content in resumes that show it', () => {
  const l = lib();
  const next = deleteSection(workspace(l, [resumeOf(l)]), 's-experience');
  assert.deepEqual(next.library.sections.map((s) => s.id), ['s-projects']);
  assert.equal(next.resumes[0].sections[0].title, 'experience');
  assert.deepEqual(titles(next.resumes[0], next.library), ['job', 'old', 'app']);
});
test('new library content is offered to existing resumes but not shown', () => {
  const l = lib();
  const resume = resumeOf(l);
  l.sections[0].entries.push(entry('new'));
  l.sections.push(section('skills', [entry('tools', { skills: ['Rust'] })]));
  const synced = withLibrary(resume, l);
  assert.deepEqual(synced.sections.map((s) => s.id), ['s-experience', 's-projects', 's-skills']);
  assert.equal(synced.sections[0].items[2].included, false);
  assert.deepEqual(titles(synced, l), ['job', 'old', 'app']);
  assert.deepEqual(withLibrary(synced, l), synced);
});
test('blank resumes start with nothing selected', () => {
  assert.deepEqual(titles(withLibrary(createResume('Blank', lib(), style, false), lib()), lib()), []);
});
test('duplicates are independent and get unique names', () => {
  const l = lib();
  const original = resumeOf(l);
  const copy = duplicateResume(original, uniqueName('Test copy', ['test COPY']));
  assert.equal(copy.name, 'Test copy 2');
  assert.notEqual(copy.id, original.id);
  copy.sections[0].items[0].included = false;
  copy.style.margins.top = 2;
  assert.equal(original.sections[0].items[0].included, true);
  assert.equal(original.style.margins.top, 0.6);
});
test('reordering moves one item and ignores unknown targets', () => {
  const list = ['a', 'b', 'c'].map((id) => ({ id }));
  assert.equal(moveById(list, 'a', 'c').map((x) => x.id).join(''), 'bca');
  assert.equal(moveById(list, 'c', 'a').map((x) => x.id).join(''), 'cab');
  assert.equal(moveById(list, 'a', 'zzz'), list);
});
test('changed fields compares lists by content', () => {
  const base = entry('x', { bullets: ['a'] });
  assert.deepEqual(changedFields(base, { ...base, bullets: ['a'] }), {});
  assert.deepEqual(changedFields(base, { ...base, bullets: ['b'] }), { bullets: ['b'] });
});
