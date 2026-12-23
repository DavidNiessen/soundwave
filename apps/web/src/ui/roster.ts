import { CHARACTERS, type CharacterId } from '@soundwave/core/net/protocol';

/** The characters as the menus show them: a name and a portrait. */
const faces = import.meta.glob<string>('./players/*.webp', { eager: true, query: '?url', import: 'default' });
export const ROSTER: { id: CharacterId; name: string; face: string }[] = CHARACTERS.map((id) => ({
  id,
  name: id[0].toUpperCase() + id.slice(1),
  face: faces[`./players/${id}.webp`],
}));
export const characterOf = (id: CharacterId) => ROSTER.find((c) => c.id === id)!;
