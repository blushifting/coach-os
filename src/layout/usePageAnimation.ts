import { useEffect, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { isFullScreen, pageAnimation } from '@/lib/page-motion';
import { tabIndexOf } from './TabBar';

/** L'écran affiché en ce moment ; pendant le rendu du suivant, c'est celui qu'on quitte. */
let shown: string | null = null;

/** À poser une fois, au-dessus de tous les écrans. */
export function useTrackPage(): void {
  const { pathname } = useLocation();
  useEffect(() => {
    shown = pathname;
  }, [pathname]);
}

/**
 * Classe d'entrée de l'écran. `fromFullScreen` : on revient d'un écran sans barre
 * d'onglets, tout le cadre entre d'un bloc.
 */
export function usePageAnimation(): { readonly enter: string; readonly fromFullScreen: boolean } {
  const { pathname } = useLocation();
  const read = () => ({
    pathname,
    enter: pageAnimation(shown, pathname, tabIndexOf),
    fromFullScreen: shown !== null && isFullScreen(shown),
  });
  // Lu une fois par écran : un nouveau rendu ne relance pas l'animation.
  const [state, setState] = useState(read);
  if (state.pathname !== pathname) {
    const next = read();
    setState(next);
    return next;
  }
  return state;
}
