import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResume, takeDates } from '../src/lib/parseResume.ts';
import { linesFromPieces } from '../src/lib/pdf.ts';

// "**" marks a bold line, "#" a large one, and "->" a wide gap between columns.
const doc = (text, flat = false) => text.split('\n').filter((l) => l.trim()).map((raw) => {
  const indent = raw.match(/^ */)[0].length;
  const body = raw.trim();
  return {
    text: body.replace(/^#|\*\*/g, '').replaceAll(' -> ', '\t'), bold: body.includes('**') || body.startsWith('#'),
    size: body.startsWith('#') ? 20 : 11, bullet: false, heading: false, indent: flat ? 0 : 36 + indent, end: flat ? 0 : 36 + indent + body.length * 5, links: [],
  };
});
const pick = (fields, ...names) => names.map((n) => fields[n]);
const find = (result, kind) => result.sections.find((s) => s.kind === kind)?.entries ?? [];

const typical = `
#Ada Example
Toronto, ON | (416) 555-0100 | ada@example.com | linkedin.com/in/ada | https://github.com/ada
SUMMARY
Engineer who enjoys reliable
systems.
WORK EXPERIENCE
**Software Engineer -> Jan 2022 – Present
Acme Corp. -> Toronto, ON
      • Reduced latency by 40% across cross-
                functional services
      • Led 3 engineers
**Software Developer Intern -> May 2021 - Aug 2021
Globex Inc -> Remote
      • Wrote tests
PROJECTS
**Solar Tracker | React, Rust, SQLite -> 2023
      • Tracked panels
**Chess Engine | C++
      • Plays chess
EDUCATION
**Bachelor of Science in Computer Science -> Sep 2018 – Apr 2022
University of Toronto -> Toronto, ON
GPA: 3.9/4.0
TECHNICAL SKILLS
Languages: Rust, TypeScript, Python
Cloud: AWS (EC2, S3), Docker
CERTIFICATIONS
AWS Certified Developer, Amazon Web Services -> Mar 2023
AWARDS
Hackathon Winner -> 2020
`;

test('reads a typical single-column resume', () => {
  const r = parseResume(doc(typical));
  assert.deepEqual(pick(r.profile, 'fullName', 'location', 'phone', 'email'), ['Ada Example', 'Toronto, ON', '(416) 555-0100', 'ada@example.com']);
  assert.deepEqual(r.profile.links, ['linkedin.com/in/ada', 'https://github.com/ada']);
  assert.equal(r.profile.summary, 'Engineer who enjoys reliable systems.');
  const [job, intern, ...more] = find(r, 'experience');
  assert.equal(more.length, 0);
  assert.deepEqual(pick(job, 'title', 'organization', 'location', 'startDate', 'endDate'), ['Software Engineer', 'Acme Corp.', 'Toronto, ON', '2022-01', 'present']);
  assert.deepEqual(job.bullets, ['Reduced latency by 40% across cross-functional services', 'Led 3 engineers']);
  assert.deepEqual(pick(intern, 'title', 'organization', 'location', 'endDate'), ['Software Developer Intern', 'Globex Inc', 'Remote', '2021-08']);
  const [solar, chess] = find(r, 'projects');
  assert.deepEqual(pick(solar, 'title', 'details', 'endDate'), ['Solar Tracker', 'React, Rust, SQLite', '2023']);
  assert.deepEqual(pick(chess, 'title', 'details'), ['Chess Engine', 'C++']);
  const [degree] = find(r, 'education');
  assert.deepEqual(pick(degree, 'title', 'organization', 'location', 'details'), ['Bachelor of Science in Computer Science', 'University of Toronto', 'Toronto, ON', 'GPA: 3.9/4.0']);
  assert.deepEqual(find(r, 'skills').map((s) => [s.title, s.skills]), [['Languages', ['Rust', 'TypeScript', 'Python']], ['Cloud', ['AWS (EC2, S3)', 'Docker']]]);
  assert.deepEqual(pick(find(r, 'certifications')[0], 'title', 'organization', 'startDate'), ['AWS Certified Developer', 'Amazon Web Services', '2023-03']);
  const awards = r.sections.find((s) => s.title === 'Awards');
  assert.deepEqual(pick(awards.entries[0], 'title', 'endDate'), ['Hackathon Winner', '2020']);
});
test('reads employer-first layouts, inline separators, and Word documents without indents', () => {
  const r = parseResume(doc(`
#Ada Example
Experience
**Acme Corp — Senior Engineer (Mar 2020 – Dec 2021)
• Built things
Globex, Data Analyst -> June 2018 to 2020
• Analyzed things
Education
Queen's University, BEng in Mechanical Engineering, 2014 - 2018
Skills
Python, Go
Docker
`, true));
  const jobs = find(r, 'experience').map((e) => pick(e, 'title', 'organization', 'startDate', 'endDate', 'bullets'));
  assert.deepEqual(jobs, [
    ['Senior Engineer', 'Acme Corp', '2020-03', '2021-12', ['Built things']],
    ['Data Analyst', 'Globex', '2018-06', '2020', ['Analyzed things']],
  ]);
  assert.deepEqual(pick(find(r, 'education')[0], 'organization', 'title', 'startDate'), ["Queen's University", 'BEng in Mechanical Engineering', '2014']);
  assert.deepEqual(find(r, 'skills')[0].skills, ['Python', 'Go', 'Docker']);
});
test('recognizes list items whose markers are drawn as shapes', () => {
  const r = parseResume(doc(`
#Ada Example
Boston, MA | ada@example.com
Experience
**Tailspin Toys -> Boston, MA
Senior Engineer -> March 2021 – Present
          Designed and shipped an internal platform used by twelve product teams, reducing the
          release time from weeks to days
          Hired 4 engineers
**Wingtip Inc. -> Remote
Data Analyst -> June 2018 – February 2021
          Automated 30 reports
Education
**University of Waterloo -> Waterloo, ON
Bachelor of Applied Science, GPA: 3.8 -> Sept. 2021 – Expected Apr 2026
`));
  assert.equal(r.profile.location, 'Boston, MA');
  const [first, second, ...more] = find(r, 'experience');
  assert.equal(more.length, 0);
  assert.deepEqual(pick(first, 'title', 'organization', 'location'), ['Senior Engineer', 'Tailspin Toys', 'Boston, MA']);
  assert.deepEqual(first.bullets, ['Designed and shipped an internal platform used by twelve product teams, reducing the release time from weeks to days', 'Hired 4 engineers']);
  assert.deepEqual(pick(second, 'title', 'location', 'bullets'), ['Data Analyst', 'Remote', ['Automated 30 reports']]);
  const [degree] = find(r, 'education');
  assert.deepEqual(pick(degree, 'title', 'details', 'startDate', 'endDate'), ['Bachelor of Applied Science', 'GPA: 3.8', '2021-09', 'Expected Apr 2026']);
});
test('taking out a link or date leaves no stray brackets', () => {
  const r = parseResume(doc(`
#Ada Example
Projects
**Solar Tracker -> Mar 2023 – Present
Marketplace Web Application (https://example.com/solar) | React, Rust
• Tracked panels
**Chess Engine [github.com/ada/chess] | C++ (Mar 2022)
• Plays chess
Certifications
Cloud Developer (Associate), Contoso (https://example.com/cert) -> 2024
`, true));
  const [solar, chess] = find(r, 'projects');
  assert.deepEqual(pick(solar, 'title', 'organization', 'details', 'url'), ['Solar Tracker', 'Marketplace Web Application', 'React, Rust', 'https://example.com/solar']);
  assert.deepEqual(pick(chess, 'title', 'details', 'url', 'endDate'), ['Chess Engine', 'C++', 'github.com/ada/chess', '2022-03']);
  assert.deepEqual(pick(find(r, 'certifications')[0], 'title', 'organization', 'url'), ['Cloud Developer (Associate)', 'Contoso', 'https://example.com/cert']);
});
test('dates are found in columns and ranges but not inside sentences', () => {
  assert.deepEqual(takeDates('Engineer\tJan 2020 – Present'), { start: '2020-01', end: 'present', rest: 'Engineer' });
  assert.deepEqual(takeDates('Intern (May – Aug 2021)'), { start: '2021-05', end: '2021-08', rest: 'Intern' });
  assert.deepEqual(takeDates('BSc\tExpected May 2027'), { start: '', end: 'Expected May 2027', rest: 'BSc' });
  assert.equal(takeDates('Served 2020 customers daily'), null);
  assert.equal(takeDates('Plain title'), null);
});
test('documents without recognizable headings produce no invented entries', () => {
  const r = parseResume(doc('#Grocery list\nMilk\nEggs'));
  assert.deepEqual(r.sections, []);
  assert.deepEqual(parseResume([]).sections, []);
});
test('PDF text becomes lines with columns, spacing, bold, and links', () => {
  const piece = (text, x, y, width, bold = false) => ({ text, x, y, width, size: 10, bold });
  const lines = linesFromPieces([
    piece('Soft', 36, 700, 20, true), piece('ware', 56, 700, 22, true), piece('Engineer', 81, 700, 40, true), piece(' ', 121, 700, 603), piece('Jan 2022', 500, 700, 40),
    piece('•', 40, 686, 4), piece('Built it', 52, 686, 30), piece(' ', 82, 686, 2),
    piece('Portfolio', 36, 672, 40),
  ], [{ url: 'https://example.com', bottom: 670, top: 682 }]);
  assert.deepEqual(lines.map((l) => l.text), ['Software Engineer\tJan 2022', '• Built it', 'Portfolio']);
  assert.deepEqual(lines.map((l) => l.bold), [true, false, false]);
  assert.deepEqual(lines[2].links, ['https://example.com']);
  assert.deepEqual([lines[1].indent, lines[1].end], [40, 82]);
});
