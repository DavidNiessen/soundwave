import { describe, expect, it } from 'vitest';
import { findSettings } from '../src/ui/findSettings';
import type { Row, Section } from '../src/ui/SettingsScreen';

const info = (id: string, label: string, help: string, disabled = false): Row => ({ kind: 'info', id, label, help, disabled, body: '' });
const all: Section[] = [
  { title: 'Video · Stage', rows: [info('glow', 'Glow', 'A bloom. It has nothing to do with rumble.')] },
  {
    title: 'Controller · Rumble',
    rows: [
      info('test', 'Test rumble', 'One pulse per lane.', true),
      info('hits', 'Hits', 'A pulse on every note.'),
      {
        kind: 'choice',
        id: 'strength',
        label: 'Rumble strength',
        help: '',
        value: 'weak',
        options: [{ value: 'weak', label: 'Weak' }],
        set: () => {},
      },
    ],
  },
];
const ids = (query: string) => findSettings(all, query).flatMap((sec) => sec.rows.map((row) => row.id));

describe('searching the settings', () => {
  it('puts what is named so first, and what cannot be changed now last in its section', () => {
    expect(ids('rumble')).toEqual(['strength', 'hits', 'test', 'glow']);
  });
  it('needs every word, in any case, and looks at the choices too', () => {
    expect(ids('RUMBLE weak')).toEqual(['strength']);
    expect(ids('rumble keyboard')).toEqual([]);
  });
  it('finds nothing for nothing', () => expect(ids('  ')).toEqual([]));
});
