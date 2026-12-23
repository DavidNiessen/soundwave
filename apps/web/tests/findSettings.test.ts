import { describe, expect, it } from 'vitest';
import { findSettings, litParts, namesGroup, type Placed } from '../src/ui/findSettings';
import type { Row } from '../src/ui/SettingsScreen';

const info = (id: string, label: string, help: string, disabled = false): Row => ({ kind: 'info', id, label, help, disabled, body: '' });
const at = (row: Row, group: string, where: string, shortcut = false): Placed => ({ row, group, where, shortcut });
const all: Placed[] = [
  at(info('offsetMs', 'Audio offset', 'Notes feel late? Move it right.'), 'playing', 'Playing Timing'),
  at(info('replays', 'Save my replays', 'Watch a song again, or later.'), 'playing', 'Playing Replays'),
  at(info('volume', 'Songs', 'The songs you play.'), 'sound', 'Sound How loud'),
  at(info('musicVolume', 'Menu music', 'The theme behind the menus.'), 'sound', 'Sound How loud'),
  at(info('glow', 'Glow', 'A bloom. It has nothing to do with rumble.'), 'picture', 'Picture Stage'),
  at(info('testRumble', 'Try the rumble', 'One pulse per lane.', true), 'controls', 'Controls Rumble'),
  at(info('rumble', 'Rumble', 'How hard the controller shakes.'), 'controls', 'Controls Controller'),
  at(
    {
      kind: 'choice',
      id: 'displayMode',
      label: 'Window',
      help: '',
      value: 'off',
      options: [
        { value: 'off', label: 'Off' },
        { value: 'fullscreen', label: 'Fullscreen' },
      ],
      set: () => {},
    },
    'picture',
    'Picture Screen',
  ),
  at(info('later', 'Watch the replays later', ''), 'controls', 'Shortcuts After a song', true),
  at(info('song.pause', 'Pause', 'Select the key to change it.'), 'controls', 'Shortcuts Playing a song', true),
];
const ids = (query: string) => findSettings(all, query).map((p) => p.row.id);

describe('searching the settings', () => {
  it('puts the setting that is named so first, and leaves out one that only mentions the word', () => {
    expect(ids('rumble')).toEqual(['rumble', 'testRumble']);
  });
  it('looks for a single letter in names only, and never at filler', () => {
    expect(ids('a')).toEqual(['offsetMs']);
    expect(ids('the')).toEqual([]);
    expect(ids('  ')).toEqual([]);
  });
  it('knows the words players use, with filler around them and a letter wrong', () => {
    expect(ids('late')).toEqual(['offsetMs']);
    expect(ids('too loud')).toEqual(['volume', 'musicVolume']);
    expect(ids('volmue')).toEqual(['volume', 'musicVolume']);
  });
  it('needs every word where a setting has them all, and makes do with some where none has', () => {
    expect(ids('menu volume')).toEqual(['musicVolume']);
    expect(ids('rumble keyboard')).toContain('rumble');
  });
  it('looks at the choices, but not at those many settings share', () => {
    expect(ids('fullscreen')).toEqual(['displayMode']);
    expect(ids('off')).not.toContain('displayMode');
  });
  it('finds the shortcuts too, after the settings and only by the very word', () => {
    expect(ids('pau')).toEqual(['song.pause']);
    expect(ids('repla')).toEqual(['replays']);
    expect(ids('replays')).toEqual(['replays', 'later']);
  });
  it('marks what was found', () => {
    expect(litParts('Audio offset', 'a')).toEqual([
      { text: 'A', on: true },
      { text: 'udio offset', on: false },
    ]);
    expect(litParts('Notes feel late', 'to late', true).filter((p) => p.on)).toEqual([{ text: 'late', on: true }]);
    expect(litParts('Volume', 'volmue')).toEqual([{ text: 'Volume', on: true }]);
  });
  it('finds a whole group by its name', () => {
    expect(namesGroup('Sound', 'sound')).toBe(true);
    expect(namesGroup('Sound', 'so')).toBe(false);
  });
});
