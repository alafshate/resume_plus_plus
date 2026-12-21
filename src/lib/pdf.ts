// Reads the text of a PDF as lines. src-tauri/src/docx.rs does the same for Word.
import type { DocumentLine } from './types';

export interface TextPiece {
  text: string;
  x: number;
  y: number;
  width: number;
  size: number;
  bold: boolean;
}
export interface LinkArea {
  url: string;
  bottom: number;
  top: number;
}

/**
 * Groups text into lines in the document's own order, which keeps the columns of
 * most multi-column resumes separate. Wide gaps become tabs.
 */
export function linesFromPieces(pieces: TextPiece[], links: LinkArea[] = []): DocumentLine[] {
  const rows: TextPiece[][] = [];
  for (const piece of pieces) {
    if (!piece.text) continue;
    const row = rows[rows.length - 1];
    // Filler spaces between columns can claim more width than the gap they fill.
    const last = row?.filter((p) => p.text.trim()).pop();
    const sameLine =
      last &&
      Math.abs(piece.y - last.y) < Math.max(piece.size, last.size) * 0.45 &&
      piece.x >= last.x + last.width - Math.max(piece.size, last.size);
    if (sameLine) row.push(piece);
    else if (piece.text.trim()) rows.push([piece]);
  }
  return rows.map((row) => {
    let text = '',
      end = row[0].x,
      bold = 0,
      total = 0;
    for (const piece of row) {
      const gap = piece.x - end;
      if (text && gap > Math.max(piece.size * 1.6, 14)) text = `${text.trimEnd()}\t`;
      else if (text && gap > piece.size * 0.18 && !/\s$/.test(text) && !/^\s/.test(piece.text)) text += ' ';
      text += piece.text;
      // Spaces used to pad a line do not move the end of its visible text.
      if (piece.text.trim()) end = piece.x + piece.width;
      const letters = piece.text.replace(/\s/g, '').length;
      total += letters;
      if (piece.bold) bold += letters;
    }
    const y = row[0].y;
    return {
      text: text.trim(),
      bold: bold * 2 > total,
      size: Math.round(Math.max(...row.map((p) => p.size)) * 10) / 10,
      bullet: false,
      heading: false,
      indent: row[0].x,
      end,
      links: links.filter((l) => l.bottom <= y + 2 && l.top >= y).map((l) => l.url),
    };
  });
}

export async function readPdf(data: Uint8Array): Promise<DocumentLine[]> {
  const [pdfjs, worker] = await Promise.all([
    import('pdfjs-dist'),
    import('pdfjs-dist/build/pdf.worker.min.mjs?url'),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data, isEvalSupported: false, verbosity: 0 });
  try {
    const document = await task.promise.catch((e: Error) => {
      throw new Error(
        e.name === 'PasswordException'
          ? 'This PDF is password-protected. Save a copy without a password and try again.'
          : 'This file is not a readable PDF.',
      );
    });
    if (document.numPages > 30) throw new Error('This PDF has more than 30 pages, which is too long for a resume.');
    const lines: DocumentLine[] = [];
    for (let number = 1; number <= document.numPages; number++) {
      const page = await document.getPage(number);
      // Font names, which reveal bold text, load with the page's drawing operations.
      const [content, annotations] = await Promise.all([
        page.getTextContent(),
        page.getAnnotations(),
        page.getOperatorList(),
      ]);
      const bold = (font: string): boolean => {
        try {
          return /bold|black|heavy|semibd|-bd\b/i.test(page.commonObjs.get(font)?.name ?? '');
        } catch {
          return false;
        }
      };
      const pieces = content.items.flatMap((item) =>
        'str' in item
          ? [
              {
                text: item.str,
                x: item.transform[4],
                y: item.transform[5],
                width: item.width,
                size: Math.hypot(item.transform[2], item.transform[3]),
                bold: bold(item.fontName),
              },
            ]
          : [],
      );
      const links = annotations.flatMap((a) =>
        a.subtype === 'Link' && typeof a.url === 'string'
          ? [{ url: a.url, bottom: Math.min(a.rect[1], a.rect[3]), top: Math.max(a.rect[1], a.rect[3]) }]
          : [],
      );
      lines.push(...linesFromPieces(pieces, links));
    }
    if (!lines.length)
      throw new Error('This PDF contains no selectable text. Scanned documents are not supported yet.');
    return lines;
  } finally {
    await task.destroy();
  }
}
