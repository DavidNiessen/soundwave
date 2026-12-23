/** Working on stylesheets as text, for picturing the HUD (see hudFilm). */

export const escapeXml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

/** Whether a selector can hold for elements with these classes: it names one of them, or no class at all. */
export function mentionsAny(selector: string, classes: ReadonlySet<string>): boolean {
  const named = selector.replace(/"[^"]*"|'[^']*'/g, '').match(/\.[a-zA-Z_][\w-]*/g);
  return !named || named.some((c) => classes.has(c.slice(1)));
}

/** Lengths in shares of the window (vw, vh, vmin, vmax) as pixels of a window this size. */
export function viewportToPixels(css: string, width: number, height: number): string {
  const one = { vw: width, vh: height, vmin: Math.min(width, height), vmax: Math.max(width, height) };
  return css.replace(
    /(?<![\w#.-])(-?(?:\d+\.?\d*|\.\d+))[dsl]?(vw|vh|vmin|vmax)\b/g,
    (_, n: string, unit: keyof typeof one) => `${+((Number(n) * one[unit]) / 100).toFixed(3)}px`,
  );
}

/** `url(…)`s made absolute against the stylesheet's own address. */
export function absoluteUrls(css: string, base: string): string {
  return css.replace(/url\("?([^")]+)"?\)/g, (all, url: string) => (/^(data:|#)/.test(url) ? all : `url("${new URL(url, base).href}")`));
}

/** Whether a face with this `unicode-range` (empty: all of them) has any character of `text`. */
export function fontCovers(range: string, text: string): boolean {
  if (!range.trim()) return true;
  const spans = range.split(',').map((r) => {
    const [from, to] = r.trim().replace(/^u\+/i, '').split('-');
    return [Number.parseInt(from.replace(/\?/g, '0'), 16), Number.parseInt((to ?? from).replace(/\?/g, 'f'), 16)];
  });
  return [...text].some((ch) => spans.some(([a, b]) => ch.codePointAt(0)! >= a && ch.codePointAt(0)! <= b));
}
