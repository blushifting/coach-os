import { useEffect, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';
import { UnfinishedSessionDialog } from '@/components/UnfinishedSessionDialog';
import { useReducedMotion } from '@/hooks/useMotion';
import { Header } from './Header';
import { TabBar } from './TabBar';
import { usePageAnimation } from './usePageAnimation';

export function TabbedLayout() {
  const { pathname } = useLocation();
  const mainRef = useRef<HTMLElement | null>(null);
  const reducedMotion = useReducedMotion();

  const { enter, fromFullScreen } = usePageAnimation();

  // Repart en haut à chaque changement d'onglet (sinon
  // un scroll laissé sur Catalogue reste appliqué quand on revient sur
  // Programme, ce qui désoriente).
  useEffect(() => {
    if (mainRef.current !== null) {
      mainRef.current.scrollTop = 0;
    }
  }, [pathname]);

  const scrollToTop = () =>
    mainRef.current?.scrollTo({ top: 0, behavior: reducedMotion ? 'auto' : 'smooth' });

  return (
    // Au retour d'un écran entier, la barre d'onglets et l'en-tête entrent avec la page.
    <div className={`flex min-h-0 flex-1 flex-col ${fromFullScreen ? enter : ''}`}>
      <Header />
      <main ref={mainRef} className="flex-1 overflow-y-auto px-5 py-4">
        {/* La clé relance l'animation. `min-h-full` + flex : une page peut choisir
            d'occuper la hauteur restante (accueil). */}
        <div key={pathname} className={`flex min-h-full flex-col ${fromFullScreen ? '' : enter}`}>
          <Outlet />
        </div>
      </main>
      <TabBar onReselect={scrollToTop} />
      <UnfinishedSessionDialog />
    </div>
  );
}
