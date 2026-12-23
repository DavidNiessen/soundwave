import { useSyncExternalStore } from 'react';

/** The width under which side by side becomes one column (the stylesheet's breakpoint). */
const NARROW = '(max-width: 900px)';
const query = () => (typeof matchMedia === 'function' ? matchMedia(NARROW) : null);
const subscribe = (fn: () => void) => {
  const q = query();
  q?.addEventListener('change', fn);
  return () => q?.removeEventListener('change', fn);
};

/** Whether the screen is too narrow for a list with a panel beside it. */
export const useNarrow = () => useSyncExternalStore(subscribe, () => query()?.matches ?? false);
