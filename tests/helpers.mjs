import { emptyFields } from '../src/lib/sections.ts';
import { createResume } from '../src/lib/resume.ts';

export const style = {
  pageSize: 'letter', pageLimit: 1, margins: { top: 0.6, right: 0.7, bottom: 0.6, left: 0.7 },
  fontFamily: 'Calibri', fontSize: 10.5, nameSize: 20, headingSize: 11.5, lineHeight: 1.2,
  sectionSpacing: 10, entrySpacing: 6, bulletSpacing: 1.5, accentColor: '#1f2937',
  headingRule: true, headingCaps: true, headerAlign: 'center', dateFormat: 'short',
};
export const profile = (values = {}) => ({
  fullName: '', headline: '', email: '', phone: '', location: '', links: [], summary: '', ...values,
});
export const entry = (id, values = {}) => ({ id, ...emptyFields(), title: id, ...values });
export const section = (kind, entries = [], title = kind) => ({ id: `s-${kind}`, kind, title, entries });
export const library = (sections, who = {}) => ({ profile: profile(who), sections });
export const resumeOf = (lib, changes = {}) => ({ ...createResume('Test', lib, style, true), ...changes });
export const workspace = (lib, resumes = []) => ({
  version: 1, library: lib, resumes, sessions: [], settings: { theme: 'system', defaultStyle: style },
});
// Approximates a proportional font; exact widths do not matter to the rules.
export const measure = (text, font) => text.length * font.size * (font.bold ? 0.53 : 0.49);
