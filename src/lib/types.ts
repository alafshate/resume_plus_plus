// Mirrors src-tauri/src/model.rs, which validates every save.
export type SectionKind =
  | 'experience'
  | 'projects'
  | 'education'
  | 'volunteering'
  | 'skills'
  | 'certifications'
  | 'custom';
export interface Fields {
  title: string;
  organization: string;
  location: string;
  startDate: string;
  endDate: string;
  url: string;
  details: string;
  bullets: string[];
  skills: string[];
}
export interface Entry extends Fields {
  id: string;
}
export interface LibrarySection {
  id: string;
  kind: SectionKind;
  title: string;
  entries: Entry[];
}
export interface Profile {
  fullName: string;
  headline: string;
  email: string;
  phone: string;
  location: string;
  links: string[];
  summary: string;
}
export interface Library {
  profile: Profile;
  sections: LibrarySection[];
}

// Linked items and sections share the ID of their library counterpart. Absent
// overrides follow the library. Detached ones outlived it and hold full content.
export interface ResumeItem {
  id: string;
  detached: boolean;
  included: boolean;
  locked: boolean;
  overrides: Partial<Fields>;
}
export interface ResumeSection {
  id: string;
  detached: boolean;
  kind: SectionKind;
  title: string | null;
  included: boolean;
  locked: boolean;
  items: ResumeItem[];
}
export const FONTS = [
  'Calibri',
  'Arial',
  'Cambria',
  'Georgia',
  'Times New Roman',
  'Segoe UI',
] as const;
export interface Margins {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
/** Margins are inches; font sizes and spacing are points. */
export interface Style {
  pageSize: 'letter' | 'a4';
  pageLimit: number;
  margins: Margins;
  fontFamily: (typeof FONTS)[number];
  fontSize: number;
  nameSize: number;
  headingSize: number;
  lineHeight: number;
  sectionSpacing: number;
  entrySpacing: number;
  bulletSpacing: number;
  accentColor: string;
  headingRule: boolean;
  headingCaps: boolean;
  headerAlign: 'left' | 'center';
  dateFormat: 'short' | 'long' | 'numeric';
}
export interface Resume {
  id: string;
  name: string;
  createdAt: number;
  updatedAt: number;
  profile: Partial<Profile>;
  sections: ResumeSection[];
  style: Style;
}

export type Decision = 'pending' | 'accepted' | 'rejected';
export interface Proposal {
  id: string;
  kind: 'include' | 'exclude' | 'content' | 'order';
  sectionId: string;
  /** The item an include, exclude, or content proposal applies to. */
  itemId: string | null;
  /** Proposed field values of a content proposal. */
  fields: Partial<Fields>;
  /** Proposed item order of an order proposal. */
  order: string[];
  reason: string;
  terms: string[];
  source: 'rules' | 'manual' | 'ai';
  decision: Decision;
}
export interface TailoringSession {
  id: string;
  title: string;
  company: string;
  description: string;
  resumeId: string | null;
  /** Fingerprint of the posting, resume, and library the proposals are for. */
  basis: string | null;
  proposals: Proposal[];
  resultResumeId: string | null;
  createdAt: number;
  updatedAt: number;
}
export interface Settings {
  theme: 'system' | 'light' | 'dark';
  defaultStyle: Style;
}
export interface Workspace {
  version: number;
  library: Library;
  resumes: Resume[];
  sessions: TailoringSession[];
  settings: Settings;
}

/** One line of an imported document. Tabs separate columns within a line. */
export interface DocumentLine {
  text: string;
  bold: boolean;
  /** Points; 0 when unknown. */
  size: number;
  bullet: boolean;
  heading: boolean;
  /** Distance from the left edge in points; 0 when unknown. */
  indent: number;
  /** Right end of the text in points; 0 when unknown. */
  end: number;
  links: string[];
}
