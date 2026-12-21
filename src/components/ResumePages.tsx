import { Fragment, memo, useCallback, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { invoke } from '@tauri-apps/api/core';
import { save } from '@tauri-apps/plugin-dialog';
import type { Library, Resume, Style } from '../lib/types';
import { PX_PER_INCH, type Layout, type Page, type PlacedBlock, type Run } from '../lib/layout';
import { layoutOf } from '../lib/measure';

const TAGS = { name: 'h1', heading: 'h2', headline: 'p', contact: 'p', row: 'p', text: 'p', bullet: 'p' } as const;

function Runs({ runs, accent }: { runs: Run[]; accent: string }) {
  return runs.map((run, i) => {
    const style: CSSProperties = {
      fontWeight: run.bold ? 700 : undefined,
      fontStyle: run.italic ? 'italic' : undefined,
      color: run.accent ? accent : undefined,
    };
    return run.href ? (
      // Links work in the exported PDF; the preview only shows them.
      <a key={i} href={run.href} tabIndex={-1} style={style} onClick={(e) => e.preventDefault()}>
        {run.text}
      </a>
    ) : (
      <span key={i} style={style}>
        {run.text}
      </span>
    );
  });
}
function BlockView({ block, layout, style }: { block: PlacedBlock; layout: Layout; style: Style }) {
  const Tag = TAGS[block.type];
  return (
    <Tag
      className="paper-block"
      data-item={block.itemId}
      data-section={block.sectionId}
      style={{
        top: layout.top + block.y,
        left: layout.left,
        width: layout.contentWidth,
        height: block.height,
        fontSize: block.size,
        lineHeight: `${block.lineHeight}px`,
        textAlign: block.align,
        paddingLeft: block.indent,
        borderBottom: block.rule ? `1px solid ${style.accentColor}` : undefined,
      }}
    >
      {block.lines.map((line, i) => (
        <span key={i} className="paper-line">
          {line.marker && <span className="paper-marker">{line.marker} </span>}
          <Runs runs={line.runs} accent={style.accentColor} />
          {line.right && (
            <Fragment>
              {' '}
              <span className="paper-right">
                <Runs runs={line.right} accent={style.accentColor} />
              </span>
            </Fragment>
          )}
        </span>
      ))}
    </Tag>
  );
}
const PaperPage = memo(function PaperPage({ page, layout, style }: { page: Page; layout: Layout; style: Style }) {
  return (
    <div
      className="paper"
      style={{ width: layout.width, height: layout.height, fontFamily: `"${style.fontFamily}", Arial, sans-serif` }}
    >
      {page.blocks.map((block, i) => (
        <BlockView key={i} block={block} layout={layout} style={style} />
      ))}
    </div>
  );
});

/** The preview: every page scaled to the available width. */
export default function ResumePages({
  layout,
  style,
  firstOnly = false,
  maxScale = 1.25,
  onSelect,
}: {
  layout: Layout;
  style: Style;
  firstOnly?: boolean;
  maxScale?: number;
  onSelect?: (sectionId: string, itemId: string | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [scale, setScale] = useState(0);
  useLayoutEffect(() => {
    const fit = () => setScale(Math.min(maxScale, ref.current!.clientWidth / layout.width));
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, [layout.width, maxScale]);
  const pages = firstOnly ? layout.pages.slice(0, 1) : layout.pages;
  return (
    <div
      className={`pages ${onSelect ? 'selectable' : ''}`}
      ref={ref}
      onClick={(e) => {
        const block = (e.target as HTMLElement).closest<HTMLElement>('.paper-block');
        if (block?.dataset.section) onSelect?.(block.dataset.section, block.dataset.item ?? null);
      }}
    >
      {scale > 0 &&
        pages.map((page, index) => {
          const over = index >= layout.limit;
          return (
            <figure
              key={index}
              className={over && !firstOnly ? 'over-limit' : ''}
              style={{ width: layout.width * scale }}
            >
              <div className="page-frame" style={{ height: layout.height * scale }}>
                <div style={{ transform: `scale(${scale})`, transformOrigin: '0 0' }}>
                  <PaperPage page={page} layout={layout} style={style} />
                </div>
              </div>
              {!firstOnly && (
                <figcaption>
                  Page {index + 1} of {pages.length}
                  {over && ` · over the ${layout.limit}-page limit`}
                </figcaption>
              )}
            </figure>
          );
        })}
    </div>
  );
}

export const fileName = (resume: Resume, library: Library) =>
  [resume.profile.fullName ?? library.profile.fullName, resume.name]
    .map((part) => part.replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' - ')
    .replace(/[. ]+$/, '') || 'Resume';

/**
 * Exports the same pages the preview shows. They are drawn once more outside the
 * application's interface, which print styles hide, and WebView2 prints them.
 */
export function usePdfExport() {
  const [printing, setPrinting] = useState<{ layout: Layout; resume: Resume } | null>(null);
  const exportPdf = useCallback(async (resume: Resume, library: Library): Promise<string | null> => {
    const name = fileName(resume, library);
    const path = await save({
      title: 'Export resume as PDF',
      defaultPath: `${name}.pdf`,
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    });
    if (!path) return null;
    const layout = layoutOf(resume, library);
    const title = document.title;
    try {
      flushSync(() => setPrinting({ layout, resume }));
      // Becomes the PDF's title.
      document.title = name;
      await document.fonts.ready;
      await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
      const result = await invoke<{ path: string }>('export_pdf', {
        path,
        width: layout.width / PX_PER_INCH,
        height: layout.height / PX_PER_INCH,
        pages: layout.pages.length,
      });
      return result.path;
    } finally {
      document.title = title;
      setPrinting(null);
    }
  }, []);
  const printLayer =
    printing &&
    createPortal(
      <div id="print-root" aria-hidden="true">
        <style>{`@page { size: ${printing.layout.width / PX_PER_INCH}in ${printing.layout.height / PX_PER_INCH}in; margin: 0 }`}</style>
        {printing.layout.pages.map((page, i) => (
          <PaperPage key={i} page={page} layout={printing.layout} style={printing.resume.style} />
        ))}
      </div>,
      document.body,
    );
  return { exportPdf, printLayer, exporting: !!printing };
}
