// End-to-end check of the built Windows application: library, builder, PDF
// export, import, tailoring, and persistence, in a temporary workspace.
//
//   npx tauri build --debug --no-bundle
//   npm run test:desktop
//
// Options after `--`: --app <path> tests another executable, and
// --screenshots <folder> saves images and an exported PDF.
import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { sleep, startApp, until } from './app.mjs';
import { docx } from './docx.mjs';

const root = fileURLToPath(new URL('../../', import.meta.url));
const option = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] ? path.resolve(process.argv[at + 1]) : null;
};
const executable = option('app') ?? path.join(root, 'src-tauri/target/debug/resume-plus-plus.exe');
if (!existsSync(executable)) throw new Error('Build the application first: npx tauri build --debug --no-bundle');
const shots = option('screenshots');
if (shots) mkdirSync(shots, { recursive: true });

let app = await startApp(executable);
const folder = app.folder;
const workspace = () => JSON.parse(readFileSync(path.join(folder, 'data/workspace.json'), 'utf8'));
const saved = (check, what) =>
  until(() => {
    try {
      return check(workspace());
    } catch {
      return false;
    }
  }, `the saved workspace to have ${what}`);
const shot = async (name) => {
  if (!shots) return;
  await sleep(150);
  await app.screenshot(path.join(shots, `${name}.png`));
};
const step = async (name, work) => {
  const start = Date.now();
  await work();
  console.log(`ok  ${name} (${Date.now() - start} ms)`);
};
/** Text of a PDF in reading order, read by the application's own importer. */
const readPdf = async (file) => {
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const task = pdfjs.getDocument({ data: new Uint8Array(readFileSync(file)), verbosity: 0 });
  const pdf = await task.promise;
  const pages = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const page = await pdf.getPage(n);
    const content = await page.getTextContent();
    const links = (await page.getAnnotations()).filter((a) => a.url).map((a) => a.url);
    pages.push({ view: page.view, items: content.items.filter((i) => i.str?.trim()), links });
  }
  const { info } = await pdf.getMetadata();
  await task.destroy();
  return { pages, title: info.Title };
};
const squash = (text) => text.replace(/\s+/g, '');
/** Each line of the preview, without scaling. */
const previewLines = () =>
  app.evaluate(`[...document.querySelectorAll('.preview-pane .paper')].map((paper) =>
    [...paper.querySelectorAll('.paper-line')].map((line) => {
      const scale = paper.getBoundingClientRect().width / paper.offsetWidth;
      const box = paper.getBoundingClientRect();
      const range = document.createRange();
      const own = [...line.children].filter((e) => !e.matches('.paper-right'));
      if (own.length) { range.setStartBefore(own[0]); range.setEndAfter(own.at(-1)); }
      const text = range.getBoundingClientRect();
      const right = line.querySelector('.paper-right')?.getBoundingClientRect();
      return { text: line.textContent, x: (text.x - box.x) / scale, end: (text.right - box.x) / scale, y: (line.getBoundingClientRect().y - box.y) / scale,
        height: line.offsetHeight, rightStart: right ? (right.x - box.x) / scale : null, paper: paper.offsetWidth };
    }))`);

const bullet = (n) => `Improved service ${n} for 40% more customers by redesigning how requests are queued, retried, and measured`;
const addEntry = async (section, noun, fields, bullets = []) => {
  await app.click(section);
  await app.click(`Add ${noun}`);
  for (const [label, value] of Object.entries(fields)) await app.fill(label, value);
  for (const [i, text] of bullets.entries()) {
    await app.click('Add bullet');
    await app.fill(`Bullet ${i + 1}`, text);
  }
  await app.click(`Save ${noun}`);
  await app.see(fields[Object.keys(fields)[0]], '.entry-list');
};

try {
  await step('starts empty and guides the first steps', async () => {
    await app.see('Get set up');
    assert.ok(!existsSync(path.join(folder, 'data/workspace.json')), 'opening writes nothing');
    await shot('01-dashboard-empty');
  });

  await step('builds a library', async () => {
    await app.click('Resume Library');
    await app.fill('Full name', 'Ada Example');
    await app.fill('Headline', 'Software Engineer');
    await app.fill('Email', 'ada@example.com');
    await app.fill('Phone', '416-555-0100');
    await app.fill('Location', 'Toronto, ON');
    await app.fill('Links, separated by commas', 'github.com/ada, linkedin.com/in/ada');
    await addEntry('Work Experience', 'position', { 'Job title': 'Software Engineer', Company: 'Northwind Labs', Location: 'Toronto, ON', 'Start date': 'Jan 2022', 'End date': 'Present' }, [bullet(1), 'Led 3 engineers building React and TypeScript dashboards', 'Organized the yearly picnic']);
    await addEntry('Work Experience', 'position', { 'Job title': 'Junior Developer', Company: 'Contoso', 'Start date': 'May 2020', 'End date': 'Dec 2021' }, ['Maintained billing reports', 'Wrote tests in Python']);
    await addEntry('Projects', 'project', { 'Project name': 'Solar Tracker', Technologies: 'React, TypeScript', Link: 'github.com/ada/solar', 'End date': '2023' }, ['Charted panel output with GraphQL']);
    await addEntry('Projects', 'project', { 'Project name': 'Garden Planner', Technologies: 'Excel' }, ['Planned beds']);
    await addEntry('Education', 'education entry', { 'Degree or program': 'BSc Computer Science', School: 'University of Toronto', 'End date': 'Apr 2020', Details: 'GPA 3.9' });
    await addEntry('Skills', 'skill group', { 'Group name': 'Languages', 'Skills, separated by commas': 'Python, Go, TypeScript, AWS (EC2, S3)' });
    const [languages] = (await saved((w) => w.library.sections.find((s) => s.id === 'skills').entries, 'skills'));
    assert.deepEqual(languages.skills, ['Python', 'Go', 'TypeScript', 'AWS (EC2, S3)']);
    assert.equal(workspace().library.sections[0].entries[0].startDate, '2022-01');
    await app.click('Work Experience');
    await shot('02-library');
  });

  await step('protects typed text from a stray click or key', async () => {
    const backdrop = `document.querySelector('.modal-backdrop').dispatchEvent(new MouseEvent('mousedown', { bubbles: true }))`;
    await app.click('Edit Junior Developer');
    await app.fill('Company', 'Typed but not saved');
    await app.evaluate(backdrop);
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'Escape', code: 'Escape' });
    await sleep(60);
    assert.equal(await app.evaluate(`testing.find('Company').value`), 'Typed but not saved');
    await app.click('Cancel');
    await app.click('Edit Junior Developer');
    assert.equal(await app.evaluate(`testing.find('Company').value`), 'Contoso');
    await app.evaluate(backdrop);
    await until(() => app.evaluate(`!document.querySelector('.modal')`), 'an unchanged dialog to close');
  });

  await step('reorders entries by keyboard and by dragging', async () => {
    const order = () => app.evaluate(`[...document.querySelectorAll('.entry-list strong')].map((e) => e.textContent).join()`);
    assert.equal(await order(), 'Software Engineer,Junior Developer');
    await app.evaluate(`testing.find('Reorder Software Engineer').focus()`);
    await app.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'ArrowDown', code: 'ArrowDown' });
    await until(async () => (await order()) === 'Junior Developer,Software Engineer', 'the keyboard to reorder');
    await sleep(60);
    assert.equal(await app.evaluate(`document.activeElement.getAttribute('aria-label')`), 'Reorder Software Engineer', 'focus follows the entry');
    await app.drag('[aria-label="Reorder Software Engineer"]', '.entry-list .sortable-row:first-child');
    assert.equal(await order(), 'Software Engineer,Junior Developer');
    await saved((w) => w.library.sections[0].entries[0].title === 'Software Engineer', 'the new order');
  });

  await step('creates a resume with a live preview', async () => {
    await app.click('My Resumes');
    await app.click('New resume');
    await app.fill('Name', 'General');
    await app.click('Create resume');
    await app.see('Ada Example', '.preview-pane');
    await app.see('WORK EXPERIENCE', '.preview-pane');
    await shot('03-builder');
  });

  await step('edits one resume without changing the library', async () => {
    await app.click('Software Engineer Northwind Labs');
    await app.fill('Job title', 'Senior Software Engineer');
    await app.see('Senior Software Engineer', '.preview-pane');
    await app.see('Edited here', '.editor-pane');
    await saved((w) => w.resumes[0].sections[0].items[0].overrides.title === 'Senior Software Engineer', 'the edit');
    assert.equal(workspace().library.sections[0].entries[0].title, 'Software Engineer');
    // An empty title is refused and the last valid one stays.
    await app.fill('Job title', '');
    await app.see('Job title is required', '.editor-pane');
    await app.see('Senior Software Engineer', '.preview-pane');
    await app.click('Use library version');
    await until(async () => !(await app.text('.preview-pane')).includes('Senior'), 'the library version');
    await app.click('Include Garden Planner');
    await until(async () => !(await app.text('.preview-pane')).includes('Garden'), 'the entry to be hidden');
  });

  await step('preview lines stay inside the margins', async () => {
    for (const lines of await previewLines())
      for (const line of lines) {
        const limit = line.rightStart ?? line.paper - 0.7 * 96;
        assert.ok(line.end <= limit + 0.5, `"${line.text}" ends at ${line.end}, limit ${limit}`);
      }
  });

  const exported = path.join(folder, 'exported résumé.pdf');
  const comparePdf = async (file, inches) => {
    const [preview, pdf] = [await previewLines(), await readPdf(file)];
    assert.equal(pdf.pages.length, preview.length);
    let largest = 0;
    pdf.pages.forEach(({ view, items }, index) => {
      assert.ok(Math.abs(view[2] / 72 - inches[0]) < 0.02 && Math.abs(view[3] / 72 - inches[1]) < 0.02, `page is ${view}`);
      const lines = preview[index];
      assert.equal(squash(items.map((i) => i.str).join('')), squash(lines.map((l) => l.text).join('')), 'same text in the same order');
      // Every line must start at the same place as in the preview.
      let at = 0;
      for (const line of lines) {
        const own = [];
        for (let text = ''; squash(text).length < squash(line.text).length; at++) {
          own.push(items[at]);
          text += items[at].str;
        }
        const [first] = own;
        largest = Math.max(largest, Math.abs((first.transform[4] * 96) / 72 - line.x));
        const baseline = view[3] - first.transform[5];
        assert.ok((baseline * 96) / 72 > line.y && (baseline * 96) / 72 < line.y + line.height, `"${line.text}" is on its line`);
      }
    });
    assert.ok(largest < 1.5, `lines start within 1.5px of the preview (${largest.toFixed(2)})`);
    return pdf;
  };
  const exportPdf = async (file) => {
    await app.answerSaveDialog(file);
    await app.click('Export PDF');
  };
  await step('exports a PDF that matches the preview', async () => {
    await exportPdf(exported);
    await app.see('Saved to');
    const pdf = await comparePdf(exported, [8.5, 11]);
    assert.ok(pdf.pages[0].links.includes('https://github.com/ada') && pdf.pages[0].links.includes('mailto:ada@example.com'));
    assert.equal(pdf.title, 'Ada Example - General');
    assert.ok(!existsSync(`${exported}.tmp`));
    assert.ok(readFileSync(exported).includes('/FontFile'), 'fonts are embedded');
    if (shots) copyFileSync(exported, path.join(shots, 'exported.pdf'));
    assert.equal(await app.evaluate(`document.querySelector('#print-root')`), null);
  });

  await step('warns about overflow and exports several pages', async () => {
    await app.click('Design');
    await app.fill('Text size in points', '14');
    await app.fill('Line height in multiples', '2');
    await app.fill('Between bullets in points', '12');
    await app.fill('Between entries in points', '24');
    await app.see('Too long by about', '.preview-pane');
    await app.see('over the 1-page limit', '.preview-pane');
    await shot('04-overflow');
    await app.answerSaveDialog(exported);
    await app.click('Export PDF');
    await app.see('Export anyway?');
    await app.click('Export 2 pages');
    await app.see('Saved to');
    await comparePdf(exported, [8.5, 11]);
    await app.fill('Size', 'a4');
    await app.fill('Font', 'Georgia');
    await app.fill('Page limit', '3');
    await app.see('more line', '.preview-pane');
    await exportPdf(exported);
    await sleep(1200);
    await app.see('Saved to');
    await comparePdf(exported, [8.27, 11.69]);
    for (const [name, value] of [['Size', 'letter'], ['Font', 'Calibri'], ['Page limit', '1'], ['Text size in points', '10.5'], ['Line height in multiples', '1.2'], ['Between bullets in points', '1.5'], ['Between entries in points', '6']]) await app.fill(name, value);
    await exportPdf(exported);
    await sleep(1200);
  });

  await step('survives closing and reopening', async () => {
    await app.click('Back to My Resumes');
    await app.click('Duplicate General');
    await app.see('General copy');
    await app.click('Resume Library');
    await app.fill('Phone', '416-555-0199');
    // Closing immediately must still save the last keystroke.
    await app.close();
    assert.equal(workspace().library.profile.phone, '416-555-0199');
    app = await startApp(executable, folder);
    await app.see('Welcome back, Ada');
    await app.see('General copy');
    await shot('05-dashboard');
  });

  await step('imports PDF and Word files and resolves conflicts', async () => {
    const word = path.join(folder, 'older.docx');
    writeFileSync(word, docx([
      '* Ada Example', 'ada@example.com | 647-555-0111 | Toronto, ON', '# Experience',
      '* Software Engineer\tJan 2022 – Present', 'Northwind Labs\tToronto, ON', '- Mentored R&D interns', `- ${bullet(1)}`,
      '* Barista\tJun 2018 – Aug 2019', 'Corner Cafe', '- Served 200 customers a day',
      '# Skills', 'Languages: Python, Rust', '# Awards', 'Hackathon Winner\t2021',
    ]));
    writeFileSync(path.join(folder, 'broken.pdf'), 'not a pdf');
    const before = workspace();
    await app.click('Import resumes');
    await app.chooseFiles([exported, word, path.join(folder, 'broken.pdf')]);
    await app.see('not a readable PDF');
    await until(async () => !(await app.text()).includes('Reading…'), 'the files to be read', 20000);
    await shot('06-import-files');
    await app.click('Check entries');
    await app.see('Barista');
    await shot('07-import-review');
    await app.click('Find duplicates');
    await app.see('1 possible duplicate');
    // The app's own export holds nothing new, which proves the round trip.
    await app.see('5 entries already in your library');
    await app.see('Barista, Hackathon Winner');
    await app.see('Contact details differ');
    await shot('08-import-conflicts');
    assert.equal(await app.evaluate(`testing.find('Review and import').disabled`), true, 'every conflict needs a decision');
    await app.click('Merge manually');
    await app.fill('Location', 'Toronto, Ontario');
    await app.evaluate(`[...document.querySelectorAll('.choices label')].find((l) => l.textContent.includes('416-555-0199')).click()`);
    await app.click('Review and import');
    await app.see('Overwrite existing content?');
    assert.deepEqual(workspace().library, before.library, 'nothing changes before confirmation');
    await app.click('Overwrite and import');
    await app.see('Import complete');
    const { library, resumes } = workspace();
    const jobs = library.sections[0].entries;
    assert.deepEqual(jobs.map((j) => j.title), ['Software Engineer', 'Junior Developer', 'Barista']);
    assert.equal(jobs[0].bullets.length, 4);
    assert.equal(jobs[0].bullets[3], 'Mentored R&D interns');
    assert.equal(jobs[0].location, 'Toronto, Ontario');
    assert.equal(library.profile.phone, '416-555-0199');
    assert.deepEqual(library.sections.find((s) => s.id === 'skills').entries.map((e) => e.skills), [['Python', 'Go', 'TypeScript', 'AWS (EC2, S3)', 'Rust']]);
    assert.equal(library.sections.at(-1).title, 'Awards');
    assert.equal(resumes.length, 2);
    assert.equal(readdirSync(path.join(folder, 'data/backups')).length, 1);
  });

  await step('tailors a copy and leaves the original and locked entries alone', async () => {
    await app.click('Job Tailoring');
    await app.click('New job posting');
    await app.fill('Job title', 'Frontend Engineer');
    await app.fill('Company', 'Fabrikam');
    await app.fill('Start from', workspace().resumes.find((r) => r.name === 'General').id);
    await app.fill('Job description', 'We build dashboards in React and TypeScript.\nRequirements: React, TypeScript, GraphQL, Kubernetes, and mentoring interns.');
    await app.click('Choose what to lock');
    await app.click('Lock Solar Tracker during tailoring');
    await shot('09-tailoring-locks');
    await app.click('Compare with posting');
    await app.see('Keyword match');
    await app.see('Kubernetes');
    await app.see('Not available yet');
    const proposals = (await saved((w) => w.sessions[0].proposals.length && w.sessions[0].proposals, 'proposals'));
    const base = workspace().resumes.find((r) => r.name === 'General');
    const solar = workspace().library.sections[1].entries[0].id;
    assert.ok(!proposals.some((p) => p.itemId === solar), 'the locked entry has no proposals');
    assert.ok(proposals.every((p) => p.source === 'rules' && p.decision === 'pending'));
    // Languages now leads with TypeScript; accept that and reword a job by hand.
    await app.click('Accept remaining');
    await app.evaluate(`[...document.querySelectorAll('.reword-list li')].find((l) => l.textContent.includes('Software Engineer')).querySelector('button').click()`);
    await app.fill('Bullet 1', 'Improved service 1 for 90% more customers');
    await app.see('Not in your original: 90%');
    await app.fill('Bullet 1', 'Redesigned request queues for 40% more customers');
    await until(async () => !(await app.text()).includes('Not in your original'), 'the warning to clear');
    await shot('10-tailoring-review');
    // A library edit makes the comparison stale instead of applying old text.
    await app.click('Resume Library');
    await app.click('Projects');
    await app.click('Edit Garden Planner');
    await app.fill('Technologies', 'Excel, VBA');
    await app.click('Save project');
    await app.click('Job Tailoring');
    await app.click('Frontend Engineer');
    await app.see('Something changed since this comparison');
    await app.click('Compare again');
    await app.click('Accept remaining');
    await app.evaluate(`[...document.querySelectorAll('.reword-list li')].find((l) => l.textContent.includes('Software Engineer')).querySelector('button').click()`);
    await app.fill('Bullet 1', 'Redesigned request queues for 40% more customers');
    await app.click('Create tailored resume');
    await app.see('Redesigned request queues', '.preview-pane');
    const after = workspace();
    const tailored = after.resumes.find((r) => r.name === 'General – Fabrikam');
    assert.deepEqual(after.resumes.find((r) => r.id === base.id), base, 'the original is unchanged');
    assert.equal(after.library.sections[0].entries[0].bullets[0], bullet(1));
    assert.equal(after.sessions[0].resultResumeId, tailored.id);
    const skills = tailored.sections.find((s) => s.id === 'skills').items[0].overrides.skills;
    assert.equal(skills[0], 'TypeScript');
    await shot('11-tailored');
  });

  await step('deleting a library entry keeps it on resumes', async () => {
    await app.click('Resume Library');
    await app.click('Projects');
    await app.click('Delete Solar Tracker');
    await app.see('appears on General');
    await app.click('Delete');
    await saved((w) => w.library.sections[1].entries.length === 1, 'the entry removed');
    assert.ok(workspace().resumes.every((r) => r.sections[1].items.some((i) => i.detached && i.overrides.title === 'Solar Tracker')));
  });

  await step('dark mode and narrow windows', async () => {
    await app.click('Settings');
    await app.click('Dark');
    assert.equal(await app.evaluate(`document.documentElement.dataset.theme`), 'dark');
    await app.see('AI rewording');
    await shot('12-settings-dark');
    await app.click('My Resumes');
    await shot('13-resumes-dark');
    await app.click('Open General – Fabrikam');
    await shot('14-builder-dark');
    // A dark interface must not darken the exported page.
    await exportPdf(exported);
    await app.see('Saved to');
    await app.evaluate(`document.querySelector('.notice .icon-button').click()`);
    await app.send('Emulation.setDeviceMetricsOverride', { width: 640, height: 800, deviceScaleFactor: 1, mobile: false });
    for (const view of ['Dashboard', 'Resume Library', 'My Resumes', 'Job Tailoring', 'Settings']) {
      await app.evaluate(`document.querySelector('.sidebar [title="${view}"]').click()`);
      await sleep(80);
      const overflow = await app.evaluate(`document.querySelector('.main-area').scrollWidth - document.querySelector('.main-area').clientWidth`);
      assert.ok(overflow <= 0, `${view} scrolls sideways by ${overflow}px at 640px`);
      if (view === 'Resume Library') await shot('15-library-narrow');
    }
    await app.evaluate(`document.querySelector('.sidebar [title="My Resumes"]').click()`);
    await app.click('Open General – Fabrikam');
    await shot('16-builder-narrow');
    await app.click('Preview');
    await app.see('Ada Example', '.preview-pane');
    await shot('17-preview-narrow');
  });

  assert.deepEqual(app.problems, [], 'no errors in the console');
  console.log('\nAll desktop checks passed.');
} catch (error) {
  await app.screenshot(path.join(shots || folder, 'failure.png')).catch(() => {});
  console.error(error);
  if (app.problems.length) console.error('Console errors:', app.problems);
  console.error(`Workspace kept for inspection: ${folder}`);
  process.exitCode = 1;
} finally {
  await app.close().catch((e) => {
    console.error(e.message);
    process.exitCode = 1;
    app.kill();
  });
  if (!process.exitCode) await app.cleanUp();
}
