import { Link, useLocation } from 'react-router-dom';
import { ChevronLeft } from '@/components/icons';

const TITLES: Record<string, string> = {
  '/programme': 'Accueil',
  '/cycle-bilan': 'Bilan de cycle',
  '/seance': 'Séance',
  '/progres': 'Progrès',
  '/catalogue': 'Exercices',
  '/profil': 'Profil',
};

export function Header() {
  const { pathname } = useLocation();
  const isBilan = pathname.startsWith('/programme/bilan/');
  const title = isBilan ? 'Bilan' : (TITLES[pathname] ?? 'Kotsh');

  return (
    <header
      // Header sticky avec backdrop-blur sur fond translucide
      // graphite (matche le body chaud). Filet rouge sang sous la bordure
      // basse pour marquer l'identité visuelle.
      // Décalage à gauche pour laisser place au filigrane K
      // (`AppShell.BrandWatermark`, fixed left-3 w-8). `pl-20` (#11i bis) pour
      // créer un écart visuel net entre le K et le titre, plutôt que de les
      // coller.
      // 1 — hauteur réduite (h-10) + paddingTop 0.4rem pour matcher
      // le centre vertical de la barre du StepIndicator d'onboarding.
      className="sticky top-0 z-10 flex items-center border-b border-sang-700/25 bg-graphite-950/85 pl-20 pr-5 backdrop-blur-md"
      style={{ paddingTop: 'max(env(safe-area-inset-top), 0.4rem)' }}
    >
      <div className="flex h-10 w-full items-center justify-between">
        <h1 className="font-display text-2xl uppercase leading-none tracking-[0.06em] text-white">
          {title}
        </h1>
        {isBilan && (
          <Link
            to="/programme"
            data-testid="btn-back-home"
            className="-my-1 mr-8 flex h-11 items-center gap-1 rounded-lg px-2 text-sm text-anthracite-200 hover:text-white"
          >
            <ChevronLeft />
            Accueil
          </Link>
        )}
      </div>
    </header>
  );
}
