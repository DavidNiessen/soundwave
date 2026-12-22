import type { Row, Section } from './SettingsScreen';

/**
 * The settings that hold every word looked for, in their name, what they do, their choices or where
 * they are. A section whose settings carry the words in their name comes before one that only
 * mentions them, and what cannot be changed right now comes last in its section.
 */
export function findSettings(all: Section[], query: string): Section[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
  return all
    .map((sec) => {
      const named = (row: Row) => has(row.label);
      const rows = sec.rows
        .filter((row) => has([row.label, row.help, sec.title, ...(row.kind === 'choice' ? row.options.map((o) => o.label) : [])].join(' ')))
        .sort((a, b) => Number(!!a.disabled) - Number(!!b.disabled) || Number(named(b)) - Number(named(a)));
      return { title: sec.title, rows, named: rows.some(named) };
    })
    .filter((sec) => sec.rows.length > 0)
    .sort((a, b) => Number(b.named) - Number(a.named));
}
