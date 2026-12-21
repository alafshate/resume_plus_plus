# resume++

A Windows desktop app for managing resumes. Keep every job, project, and skill in one library, build resumes that select from it, and tailor a copy for each job posting. Everything is stored on your computer.

Built with Tauri 2, React 19, TypeScript, and Rust.

## What it does

- **Resume Library.** Contact details, work experience, projects, education, skills, volunteering, certifications, and custom sections. Add, edit, delete, and reorder entries and sections.
- **My Resumes.** Each resume selects entries from the library. Edits made on a resume apply to that resume only, unless you choose **Update library**. The preview is paginated, updates as you type, and shows how many lines are free or over the page limit.
- **Job Tailoring.** Paste a posting, lock what must not change, then accept or reject each proposed change side by side. The result is a new resume; the original is not modified.
- **Import.** Read several PDF and Word (.docx) resumes at once, correct what was extracted, and resolve duplicates by keeping the existing version, using the imported one, keeping both, or merging them.
- **PDF export.** Selectable, searchable text in reading order, with the same line and page breaks as the preview.

Sections and entries can be reordered by dragging their handle, or with the arrow keys while the handle is focused.

## Install and run

Requires Windows 10 or 11 with the Microsoft Edge WebView2 Runtime, which Windows 11 includes.

After [building](#build-the-installer), run `artifacts/resume++_1.0.0_x64-setup.exe`, or open `artifacts/resume++.exe` directly. The executables are unsigned, so Windows may show a SmartScreen warning.

## Development

Install [Node.js](https://nodejs.org) 22.9 or newer, [Rust](https://rustup.rs), and Visual Studio Build Tools with **Desktop development with C++** and a Windows SDK. See the [Tauri prerequisites](https://v2.tauri.app/start/prerequisites/).

```bash
rustup toolchain install stable-x86_64-pc-windows-msvc --profile minimal
npm install
npm run desktop
```

`rust-toolchain.toml` selects the MSVC toolchain for this project only. The development server uses port 1430.

### Configuration

None is required. To change a default, copy `.env.example` to `.env`; `npm run desktop` loads it.

| Variable | Purpose | Default |
| --- | --- | --- |
| `RESUMEPP_DATA_DIR` | Absolute folder for the workspace and its backups | `%APPDATA%\dev.resumeplusplus.desktop` |

The installed app reads the same variable from the Windows environment.

### Checks

```bash
npm run build          # production interface; the Rust tests need it once
npm run check          # types, unit tests, and Rust tests, run in parallel
npm test               # unit tests only

npx tauri build --debug --no-bundle
npm run test:desktop   # drives the built app from start to finish
```

The desktop test opens a real window with a temporary workspace. It covers editing, dragging, export, import, tailoring, and reopening, and compares the exported PDF with the preview line by line. Close resume++ before running it, because only one copy can be open.

### Build the installer

```bash
node scripts/build-windows.mjs
```

This runs the checks and writes the executable, installer, and checksums to `artifacts/`. The GitHub Actions workflow does the same.

## Architecture

| Path | Responsibility |
| --- | --- |
| `src/views`, `src/components` | Pages and reusable interface parts |
| `src/lib` | Rules as pure functions: resumes, page layout, parsing, duplicates, proposals |
| `src/services` | Contracts and engines for ranking, selection, rewording, and extraction |
| `src-tauri/src/model.rs` | Persisted data types and validation |
| `src-tauri/src/store.rs` | Loading, atomic saves, migrations, and backups |
| `src-tauri/src/docx.rs`, `pdf.rs` | Reading Word files; printing PDFs through WebView2 |

**Resumes reference the library.** A resume stores entry IDs and only the fields it changes, so library updates reach every field that was not edited. If you delete a library entry, resumes that show it keep their own copy.

**One layout for preview and PDF.** `src/lib/layout.ts` decides every line break and page break. The preview and the PDF both draw that result, and an export is rejected if its page count differs. Fonts come from Windows and are embedded in the PDF.

### Data and migrations

All data is in `workspace.json`. Every save is validated in Rust, written to a temporary file, and then swapped in. A damaged file is reported and left untouched.

The last 20 backups are kept in `backups/`. One is made before each import, before deleting a resume or library content, before a resume edit replaces a library entry, and before any migration. To restore one, close resume++ and replace `workspace.json` with it.

The document has a `version`. To change its format, raise `VERSION` in `model.rs`, append a step to `MIGRATIONS` in `store.rs`, and update `src/lib/types.ts`. Older files upgrade when opened.

## Import limits

Extraction uses fixed rules for common headings, dates, and contact details, so check the result before merging. Not supported:

- Scanned PDFs, because there is no text recognition
- Password-protected PDFs, PDFs over 30 pages, and files over 20 MB
- The older `.doc` format

## AI features

**No AI is implemented, and nothing is sent to any service.** The app marks these features as not available yet.

| Capability | Works now, without AI | Deferred |
| --- | --- | --- |
| Relevance ranking | Shared-keyword scoring that lists the matching terms | Judging relevance by meaning |
| Content selection | Choosing and ordering entries, bullets, and skills to fit the page limit | Weighing which experience makes the strongest case |
| Rewording | Editing by hand, with a warning about figures or names missing from the original | Automatic paraphrasing |
| Resume extraction | Rules for common layouts | Reading unusual layouts |

To add a provider, implement an interface from `src/services/contracts.ts` and register it in `src/services/registry.ts`. The workflow enforces these limits on any provider:

- Locked sections and entries cannot be changed.
- A rewrite containing a figure or name that the original lacks is discarded.
- Every remaining change is a proposal that the user must accept.

The figure and name check cannot detect a change in meaning, so a provider must also preserve the facts, as its contract requires. A provider that uses the network will also need its address added to the content security policy in `tauri.conf.json`.
