import { useEffect } from 'react';
import { setStageCovered } from '../render/stage/StageView';

/** Rests the 3D stage while a screen's solid ground hides it, so the menus cost the graphics card nothing. */
export function useStageCovered(on = true) {
  useEffect(() => {
    if (!on) return;
    setStageCovered('menu', true);
    return () => setStageCovered('menu', false);
  }, [on]);
}
