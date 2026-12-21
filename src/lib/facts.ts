// Finds claims in reworded text that the source does not support. It checks
// figures and names, the parts of a resume that must never be invented. It
// cannot judge meaning, so the user still approves every change.
const figures = (text: string) =>
  (text.match(/[$€£]?\d[\d,.]*\s?(?:%|percent|[kmb]\b|x\b|\+)?/gi) || []).map((raw) => ({
    raw: raw.trim(),
    key: raw
      .toLowerCase()
      .replace(/percent/, '%')
      .replace(/[\s,+]/g, '')
      .replace(/\.$/, ''),
  }));
const words = (text: string) => text.match(/[\p{L}\p{N}][\p{L}\p{N}+#.'’-]*/gu) || [];
const keyOf = (word: string) =>
  word
    .toLowerCase()
    .replace(/[.'’-]+$/, '')
    .replace(/['’]s$/, '');
/** Capitalized mid-sentence, or containing capitals, digits, or symbols inside. */
const isName = (word: string, index: number) =>
  /\p{L}/u.test(word) && (/^.+[\p{Lu}+#]/u.test(word) || (index > 0 && /^\p{Lu}/u.test(word)));

/** Figures and names in `proposed` that appear nowhere in `source`. */
export function unsupportedClaims(source: string[], proposed: string[]): string[] {
  const text = source.join('\n');
  const knownFigures = new Set(figures(text).map((f) => f.key));
  const knownWords = new Set(words(text).map(keyOf));
  const found = new Set<string>();
  for (const sentence of proposed.flatMap((p) => p.split(/(?<=[.!?])\s+/))) {
    for (const { raw, key } of figures(sentence)) if (!knownFigures.has(key)) found.add(raw);
    words(sentence).forEach((word, index) => {
      const known = keyOf(word)
        .split('-')
        .every((part) => knownWords.has(part) || knownWords.has(keyOf(word)));
      if (isName(word, index) && !known && !/^\d/.test(word)) found.add(word.replace(/[.'’-]+$/, ''));
    });
  }
  return [...found];
}
