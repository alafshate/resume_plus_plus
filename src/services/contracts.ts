// Interfaces between the application and anything that ranks, selects, rewrites,
// or extracts resume content. Views depend on these, never on an engine, so an
// AI provider can be added in registry.ts without changing the workflow.
import type { DocumentLine, Fields, Library, Proposal, Resume, SectionKind } from '../lib/types';
import type { ExtractedResume } from '../lib/importPlan';
import type { Fit } from '../lib/layout';

export interface ServiceInfo {
  name: string;
  description: string;
  /** `rules` runs locally and deterministically; `ai` uses a model. */
  engine: 'rules' | 'ai';
  available: boolean;
}
export class ServiceUnavailableError extends Error {
  constructor(name: string) {
    super(`${name} is not available yet.`);
    this.name = 'ServiceUnavailableError';
  }
}

export interface JobPosting {
  title: string;
  description: string;
}
export interface JobTerm {
  /** Normalized form used for matching. */
  key: string;
  label: string;
  weight: number;
}
export interface RankedEntry {
  /** 0 to 1, relative to the most relevant entry. */
  score: number;
  terms: string[];
  /** Relevance of each bullet, 0 to 1, in the entry's order. */
  bullets: number[];
  /** Relevance of each skill, in the entry's order. */
  skills: number[];
}
export interface Ranking {
  terms: JobTerm[];
  entries: Map<string, RankedEntry>;
}
export interface Candidate {
  id: string;
  kind: SectionKind;
  fields: Fields;
}
/** Scores how relevant each entry is to a job. Must not change any content. */
export interface RelevanceRanker {
  info: ServiceInfo;
  rank(job: JobPosting, candidates: Candidate[]): Promise<Ranking>;
}

export interface SelectionRequest {
  resume: Resume;
  library: Library;
  ranking: Ranking;
  /** Lays the resume out and reports whether it fits its page limit. */
  fit: (resume: Resume) => Fit;
}
/**
 * Proposes which entries, bullets, and skills to show and in what order. May
 * only select and reorder the user's text, and must leave locked content alone.
 */
export interface ContentSelector {
  info: ServiceInfo;
  select(request: SelectionRequest): Promise<Proposal[]>;
}

export interface ParaphraseRequest {
  job: JobPosting;
  terms: JobTerm[];
  items: { id: string; kind: SectionKind; fields: Fields }[];
  /** Lines to save, or 0 when the resume already fits. */
  linesOver: number;
}
export interface Paraphrase {
  id: string;
  bullets: string[];
  reason: string;
}
/**
 * Rewords bullets for relevance and length.
 *
 * Implementations must preserve meaning, achievements, and measurable results,
 * and must never add a qualification, tool, employer, title, date, or figure
 * that is absent from the source. The workflow does not rely on that promise:
 * it discards any rewrite in which lib/facts.ts finds an unsupported claim, and
 * shows the rest as proposals the user must accept.
 */
export interface Paraphraser {
  info: ServiceInfo;
  paraphrase(request: ParaphraseRequest): Promise<Paraphrase[]>;
}

/** Turns document text into entries. The user reviews every result. */
export interface ResumeExtractor {
  info: ServiceInfo;
  extract(lines: DocumentLine[]): Promise<ExtractedResume>;
}

export interface Services {
  ranker: RelevanceRanker;
  selector: ContentSelector;
  paraphraser: Paraphraser;
  extractor: ResumeExtractor;
}
