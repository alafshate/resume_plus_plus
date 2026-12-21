import { useMemo } from 'react';
import type { Library, Resume } from './types';
import { layoutResume, pageFit, type Fit, type Layout, type Measure } from './layout';
import { resolveResume } from './resume';

const context = document.createElement('canvas').getContext('2d')!;
// Matches the .paper styles: unhinted widths that are the same in print.
context.fontKerning = 'normal';
context.textRendering = 'geometricPrecision';
const widths = new Map<string, number>();

export const measureText: Measure = (text, { family, size, bold, italic }) => {
  const font = `${italic ? 'italic ' : ''}${bold ? '700 ' : ''}${size}px "${family}", Arial, sans-serif`;
  const key = `${font}|${text}`;
  let width = widths.get(key);
  if (width === undefined) {
    if (widths.size > 50_000) widths.clear();
    context.font = font;
    width = context.measureText(text).width;
    widths.set(key, width);
  }
  return width;
};
export const layoutOf = (resume: Resume, library: Library): Layout =>
  layoutResume(resolveResume(resume, library), resume.style, measureText);
export const fitOf = (resume: Resume, library: Library): Fit => pageFit(layoutOf(resume, library));
export const useLayout = (resume: Resume, library: Library): Layout =>
  useMemo(() => layoutOf(resume, library), [resume, library]);
