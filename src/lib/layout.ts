// Turns a resume into positioned lines on pages. The preview and the PDF both
// draw this result, so line breaks and page breaks are identical in each.
import type { Profile, Style } from './types';
import type { ResolvedItem, ResolvedResume, ResolvedSection } from './resume';
import { displayUrl, formatDate, formatRange, hrefOf } from './sections';

export interface Font {
  family: Style['fontFamily'];
  /** CSS pixels. */
  size: number;
  bold: boolean;
  italic: boolean;
}
/** Returns the width of `text` in CSS pixels. */
export type Measure = (text: string, font: Font) => number;

export interface Run {
  text: string;
  bold?: boolean;
  italic?: boolean;
  accent?: boolean;
  href?: string;
}
export interface Line {
  runs: Run[];
  /** Right-aligned text on the same line, such as dates. */
  right?: Run[];
  /** Marker drawn in the hanging indent of a bullet's first line. */
  marker?: string;
}
export interface Block {
  type: 'name' | 'headline' | 'contact' | 'heading' | 'row' | 'text' | 'bullet';
  /** Identifies the section and item a block belongs to. */
  sectionId?: string;
  itemId?: string;
  size: number;
  align: 'left' | 'center';
  indent: number;
  lineHeight: number;
  lines: Line[];
  height: number;
  /** Space above the block, dropped at the top of a page. */
  before: number;
  /** Never the last block on a page while more of its group follows. */
  keepWithNext: boolean;
  rule: boolean;
}
export interface PlacedBlock extends Block {
  y: number;
}
export interface Page {
  blocks: PlacedBlock[];
  used: number;
}
export interface Layout {
  pages: Page[];
  width: number;
  height: number;
  left: number;
  top: number;
  contentWidth: number;
  contentHeight: number;
  limit: number;
  /** Height of the content past the page limit. */
  overflow: number;
  /** Unused height within the page limit. */
  free: number;
  /** Height of one body line, for describing space in lines. */
  line: number;
}

export const PX_PER_INCH = 96;
const pt = (points: number) => (points * PX_PER_INCH) / 72;
export const pageInches = (size: Style['pageSize']) =>
  size === 'a4' ? { width: 8.27, height: 11.69 } : { width: 8.5, height: 11 };
const RULE_HEIGHT = 3;
const GAP = 12;

interface Piece extends Run {
  width: number;
}
const sameStyle = (a: Run, b: Run) =>
  a.bold === b.bold && a.italic === b.italic && a.accent === b.accent && a.href === b.href;
const graphemes = (text: string) =>
  Array.from(new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(text), (s) => s.segment);

/**
 * Greedy line breaking across styled runs. Breaks only at spaces so extracted
 * text keeps whole words, except for a word wider than the line itself.
 */
export function wrap(runs: Run[], width: number, measure: (run: Run) => number): Run[][] {
  const lines: Run[][] = [];
  let line: Piece[] = [],
    used = 0,
    word: Piece[] = [],
    space: Piece | null = null;
  const push = () => {
    const merged: Run[] = [];
    for (const { width: _, ...run } of line) {
      const last = merged[merged.length - 1];
      if (last && sameStyle(last, run)) last.text += run.text;
      else merged.push({ ...run });
    }
    if (merged.length) lines.push(merged);
    line = [];
    used = 0;
  };
  const place = () => {
    if (!word.length) return;
    const size = word.reduce((sum, piece) => sum + piece.width, 0);
    const gap = line.length && space ? space.width : 0;
    if (line.length && used + gap + size > width) push();
    else if (line.length && space) {
      line.push(space);
      used += space.width;
    }
    space = null;
    if (size <= width) {
      line.push(...word);
      used += size;
    } else
      for (const piece of word)
        for (const text of graphemes(piece.text)) {
          const part = { ...piece, text, width: measure({ ...piece, text }) };
          if (line.length && used + part.width > width) push();
          line.push(part);
          used += part.width;
        }
    word = [];
  };
  for (const run of runs)
    for (const text of run.text.split(/(\s+)/)) {
      if (!text) continue;
      if (/^\s+$/.test(text)) {
        place();
        space = { ...run, text: ' ', width: measure({ ...run, text: ' ' }) };
      } else word.push({ ...run, text, width: measure({ ...run, text }) });
    }
  place();
  push();
  return lines;
}

/** Packs whole items onto lines, so a contact detail is never split in two. */
export function wrapItems(items: Run[], separator: string, width: number, measure: (run: Run) => number): Run[][] {
  const gap = measure({ text: separator });
  const lines: { runs: Run[]; used: number }[] = [];
  for (const item of items) {
    const size = measure(item);
    const line = lines[lines.length - 1];
    if (line && line.used + gap + size <= width) {
      line.runs.push({ text: separator }, item);
      line.used += gap + size;
    } else if (size <= width) lines.push({ runs: [item], used: size });
    else for (const runs of wrap([item], width, measure)) lines.push({ runs, used: width });
  }
  return lines.map((line) => line.runs);
}

/** Assigns blocks to pages without splitting a block or stranding a heading. */
export function paginate(blocks: Block[], height: number): Page[] {
  const pages: Page[] = [{ blocks: [], used: 0 }];
  const start = () => pages.push({ blocks: [], used: 0 });
  // A block taller than a page is the only kind that may be split, by line.
  const pieces = blocks.flatMap((block) => {
    if (block.height <= height || block.lines.length < 2) return [block];
    const count = Math.max(1, Math.floor((height - RULE_HEIGHT) / block.lineHeight));
    const parts: Block[] = [];
    for (let i = 0; i < block.lines.length; i += count) {
      const lines = block.lines.slice(i, i + count);
      parts.push({
        ...block,
        lines,
        height: lines.length * block.lineHeight,
        before: i ? 0 : block.before,
        keepWithNext: false,
      });
    }
    return parts;
  });
  for (let i = 0; i < pieces.length; ) {
    let end = i;
    while (pieces[end].keepWithNext && end + 1 < pieces.length) end++;
    let group = pieces.slice(i, end + 1);
    const total = group.reduce((sum, b, n) => sum + b.height + (n ? b.before : 0), 0);
    if (total > height) group = [pieces[i]];
    const needed = Math.min(total, group.reduce((sum, b, n) => sum + b.height + (n ? b.before : 0), 0));
    let page = pages[pages.length - 1];
    // Half a pixel absorbs rounding when content exactly fills a page.
    if (page.blocks.length && page.used + group[0].before + needed > height + 0.5) {
      start();
      page = pages[pages.length - 1];
    }
    for (const block of group) {
      const y = page.used + (page.blocks.length ? block.before : 0);
      page.blocks.push({ ...block, y });
      page.used = y + block.height;
    }
    i += group.length;
  }
  return pages;
}

const present = (runs: (Run | '' | null | undefined | false)[]) =>
  runs.filter((run): run is Run => !!run && !!run.text.trim());
/** Joins the non-empty parts with a bar. */
function joined(parts: (Run | '' | null | false)[]): Run[] {
  return present(parts).flatMap((run, i) => (i ? [{ text: ' | ' }, run] : [run]));
}

export function layoutResume(resume: ResolvedResume, style: Style, measure: Measure): Layout {
  const page = pageInches(style.pageSize);
  const px = (inches: number) => inches * PX_PER_INCH;
  const contentWidth = px(page.width - style.margins.left - style.margins.right);
  const contentHeight = px(page.height - style.margins.top - style.margins.bottom);
  const body = pt(style.fontSize);
  const blocks: Block[] = [];

  const widthOf = (size: number) => (run: Run) =>
    measure(run.text, { family: style.fontFamily, size, bold: !!run.bold, italic: !!run.italic });
  const add = (
    type: Block['type'],
    runs: Run[],
    options: Partial<Pick<Block, 'size' | 'align' | 'indent' | 'before' | 'keepWithNext' | 'rule'>> & {
      right?: Run[];
      marker?: string;
      separator?: string;
      sectionId?: string;
      itemId?: string;
    } = {},
  ) => {
    const { right, marker, sectionId, itemId, rule = false } = options;
    const size = options.size ?? body;
    const indent = options.indent ?? 0;
    const rightWidth = right?.length
      ? right.reduce((sum, run) => sum + widthOf(size)(run), 0) + GAP
      : 0;
    // Shaping whole lines can differ from summed words by a fraction of a pixel.
    const available = Math.max(40, contentWidth - indent - rightWidth - 1);
    const wrapped = options.separator
      ? wrapItems(present(runs), options.separator, available, widthOf(size))
      : wrap(runs, available, widthOf(size));
    const lines: Line[] = wrapped.map((line) => ({ runs: line }));
    if (!lines.length && !right?.length) return;
    if (!lines.length) lines.push({ runs: [] });
    if (right?.length) lines[0].right = right;
    if (marker) lines[0].marker = marker;
    const lineHeight = size * style.lineHeight;
    blocks.push({
      type,
      sectionId,
      itemId,
      size,
      align: options.align ?? 'left',
      indent,
      lineHeight,
      lines,
      height: lines.length * lineHeight + (rule ? RULE_HEIGHT : 0),
      before: blocks.length ? (options.before ?? 0) : 0,
      keepWithNext: options.keepWithNext ?? false,
      rule,
    });
  };

  header(resume.profile, style, add);
  for (const section of resume.sections) {
    add('heading', [{ text: style.headingCaps ? section.title.toUpperCase() : section.title, bold: true, accent: true }], {
      size: pt(style.headingSize),
      before: pt(style.sectionSpacing),
      keepWithNext: true,
      rule: style.headingRule,
      sectionId: section.id,
    });
    section.items.forEach((item, index) => {
      const from = blocks.length;
      addItem(section, item, style, (type, runs, options) =>
        add(type, runs, { ...options, sectionId: section.id, itemId: item.id }),
      );
      const own = blocks.slice(from);
      if (!own.length) return;
      own[0].before = pt(
        index === 0
          ? Math.min(3, style.sectionSpacing)
          : section.kind === 'skills'
            ? style.bulletSpacing
            : style.entrySpacing,
      );
      // Title rows stay with the first line of detail beneath them.
      own.forEach((block, i) => {
        block.keepWithNext = block.type === 'row' && i + 1 < own.length;
      });
    });
  }

  const pages = paginate(blocks, contentHeight);
  const limit = style.pageLimit;
  const last = pages[Math.min(pages.length, limit) - 1];
  return {
    pages,
    width: px(page.width),
    height: px(page.height),
    left: px(style.margins.left),
    top: px(style.margins.top),
    contentWidth,
    contentHeight,
    limit,
    overflow: pages.slice(limit).reduce((sum, p) => sum + p.used, 0),
    free:
      pages.length > limit
        ? 0
        : Math.max(0, contentHeight - last.used) + (limit - pages.length) * contentHeight,
    line: body * style.lineHeight,
  };
}

type Add = (
  type: Block['type'],
  runs: Run[],
  options?: {
    size?: number;
    align?: Block['align'];
    indent?: number;
    before?: number;
    right?: Run[];
    marker?: string;
    /** Treats runs as whole items with this text between them. */
    separator?: string;
  },
) => void;

function header(profile: Profile, style: Style, add: Add) {
  const align = style.headerAlign;
  add('name', [{ text: profile.fullName, bold: true, accent: true }], { size: pt(style.nameSize), align });
  add('headline', [{ text: profile.headline }], { size: pt(style.fontSize + 1), align });
  const link = (text: string): Run => ({ text: displayUrl(text), href: hrefOf(text) ?? undefined });
  add(
    'contact',
    [{ text: profile.location }, { text: profile.phone }, link(profile.email), ...profile.links.map(link)],
    { align, before: 2, separator: ' | ' },
  );
  for (const [i, paragraph] of profile.summary.split(/\n+/).entries())
    add('text', [{ text: paragraph }], { before: pt(i ? style.bulletSpacing : style.entrySpacing) });
}

function addItem(section: ResolvedSection, { fields: f }: ResolvedItem, style: Style, add: Add) {
  const url: Run | '' = f.url && { text: displayUrl(f.url), href: hrefOf(f.url) ?? undefined };
  const title: Run = { text: f.title, bold: true };
  if (section.kind === 'skills') {
    add('text', f.skills.length ? [{ text: `${f.title}:`, bold: true }, { text: ` ${f.skills.join(', ')}` }] : [title]);
    return;
  }
  if (section.kind === 'certifications') {
    const issued = formatDate(f.startDate, style.dateFormat);
    const expires = formatDate(f.endDate, style.dateFormat);
    const date = expires && expires !== 'Present' ? `${issued ? `${issued}, ` : ''}expires ${expires}` : issued;
    add('row', joined([title, { text: f.organization }, url]), { right: present([{ text: date }]) });
    return;
  }
  const dates = present([{ text: formatRange(f.startDate, f.endDate, style.dateFormat) }]);
  const location = present([{ text: f.location }]);
  if (section.kind === 'projects') {
    add('row', joined([title, { text: f.details, italic: true }]), { right: dates });
    add('row', joined([{ text: f.organization, italic: true }, url]), { right: location });
  } else {
    add('row', [title], { right: dates });
    add('row', joined([{ text: f.organization, italic: true }, url]), { right: location });
    add('text', [{ text: f.details }]);
  }
  for (const bullet of f.bullets)
    add('bullet', [{ text: bullet }], {
      indent: pt(style.fontSize * 1.1),
      before: pt(style.bulletSpacing),
      marker: '•',
    });
}

/* ---------- Describing the fit ---------- */

export interface Fit {
  status: 'fits' | 'over';
  pages: number;
  limit: number;
  /** Whole body lines past the limit, or free within it. */
  lines: number;
}
export function pageFit(layout: Layout): Fit {
  const over = layout.pages.length > layout.limit;
  return {
    status: over ? 'over' : 'fits',
    pages: layout.pages.length,
    limit: layout.limit,
    lines: over
      ? Math.max(1, Math.ceil(layout.overflow / layout.line))
      : Math.floor(layout.free / layout.line),
  };
}
