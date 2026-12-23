import type { Part } from '@soundwave/core/chart/types';
import type { CharacterId } from '@soundwave/core/net/protocol';

/** Who plays each part where no player has chosen: the band as it stands on every stage. */
export const DEFAULT_BAND: Record<Part, CharacterId> = { lead: 'blaze', bass: 'pixel', vocals: 'nova', drums: 'rook' };

/** The stage's own names for the parts (the venues' data calls the singer's mark `vox`). */
export const partOf = (key: string): Part => (key === 'vox' ? 'vocals' : (key as Part));
export const keyOf = (part: Part): string => (part === 'vocals' ? 'vox' : part);
