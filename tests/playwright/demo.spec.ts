import { expect, test } from '@playwright/test';
import { runOnboardingMinimal } from './_helpers';

/**
 * E2E mode démo persona Alex — Conv #13e (refonte tour guidé),
 * Conv #15-3 (étape Profil retirée → 5 étapes).
 *
 * Parcours :
 *   1. Onboarding préset par défaut → arrive sur `/programme`.
 *   2. WelcomeBanner CTA → enterDemoMode → overlay welcome démo.
 *   3. Commencer la visite → bandeau étape 1 (Programme).
 *   4. Suivant × N → on traverse les 5 étapes, chacune sur sa route.
 *   5. Démarrer ma vraie 1re séance → exit + retour /programme.
 */

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
  await context.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('coach-os');
      indexedDB.deleteDatabase('coach-os-db');
    } catch {
      /* noop */
    }
    try {
      localStorage.clear();
    } catch {
      /* noop */
    }
  });
});

test("démo Alex : tour guidé complet 6 étapes + sortie", async ({ page }) => {
  await runOnboardingMinimal(page);

  // 1. WelcomeBanner CTA → entrée démo
  await expect(page.getByTestId('welcome-banner')).toBeVisible();
  await page.getByTestId('btn-start-demo-from-welcome').click();

  // 2. Overlay welcome + ExitButton (mais pas encore le bandeau du tour)
  await expect(page.getByTestId('demo-welcome-overlay')).toBeVisible();
  await expect(page.getByTestId('btn-exit-demo')).toBeVisible();

  // 3. Démarrer la visite → étape 1 = Programme
  await page.getByTestId('btn-demo-start').click();
  await expect(page.getByTestId('demo-welcome-overlay')).toBeHidden();
  await expect(page.getByTestId('demo-tour-step-programme')).toBeVisible();
  await expect(page).toHaveURL(/\/programme$/);

  // 4. Suivant → étape 2 = Séance
  await page.getByTestId('btn-tour-next').click();
  await expect(page.getByTestId('demo-tour-step-seance')).toBeVisible();
  await expect(page).toHaveURL(/\/seance\/runner$/);

  // 5. Suivant → étape 3 = Effort (Conv #15-9)
  await page.getByTestId('btn-tour-next').click();
  await expect(page.getByTestId('demo-tour-step-effort')).toBeVisible();
  await expect(page).toHaveURL(/\/seance\/runner$/);

  // 6. Suivant → étape 4 = Force (sur /progres, sous-onglet "force" auto-cliqué)
  await page.getByTestId('btn-tour-next').click();
  await expect(page.getByTestId('demo-tour-step-progres-force')).toBeVisible();
  await expect(page).toHaveURL(/\/progres$/);

  // Toucher le nom d'un exercice ouvre sa fiche.
  await page.locator('[data-testid^="force-name-"]').first().click();
  await expect(page.getByTestId('catalogue-detail-e1rm')).toBeVisible();
  await page.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByTestId('catalogue-detail-content')).toBeHidden();

  // 7. Suivant → étape 5 = Bilan de cycle
  await page.getByTestId('btn-tour-next').click();
  await expect(page.getByTestId('demo-tour-step-cycle-bilan')).toBeVisible();
  await expect(page).toHaveURL(/\/cycle-bilan$/);

  // 8. Suivant → étape 6 = Sortie (bouton Démarrer ma vraie 1re séance)
  await page.getByTestId('btn-tour-next').click();
  await expect(page.getByTestId('demo-tour-step-done')).toBeVisible();
  await expect(page.getByTestId('btn-tour-finish')).toBeVisible();

  // 9. Finish → exit + retour programme + welcome banner restauré
  await page.getByTestId('btn-tour-finish').click();
  await expect(page.getByTestId('btn-exit-demo')).toBeHidden();
  await expect(page).toHaveURL(/\/programme$/);
  await expect(page.getByTestId('welcome-banner')).toBeVisible();
});

test('démo Alex : bouton Précédent revient à l\'étape précédente', async ({
  page,
}) => {
  await runOnboardingMinimal(page);
  await page.getByTestId('btn-start-demo-from-welcome').click();
  await page.getByTestId('btn-demo-start').click();

  // Étape 1 → 2 → retour 1 via Précédent
  await page.getByTestId('btn-tour-next').click();
  await expect(page.getByTestId('demo-tour-step-seance')).toBeVisible();
  await expect(page).toHaveURL(/\/seance\/runner$/);
  await page.getByTestId('btn-tour-prev').click();
  await expect(page.getByTestId('demo-tour-step-programme')).toBeVisible();
  await expect(page).toHaveURL(/\/programme$/);
});

test('démo Alex : Précédent étape 1 rouvre la welcome overlay (Conv #15-3)', async ({
  page,
}) => {
  await runOnboardingMinimal(page);
  await page.getByTestId('btn-start-demo-from-welcome').click();
  await page.getByTestId('btn-demo-start').click();
  await expect(page.getByTestId('demo-tour-step-programme')).toBeVisible();

  // Précédent depuis étape 1 → ré-ouvre l'overlay welcome
  await page.getByTestId('btn-tour-prev').click();
  await expect(page.getByTestId('demo-welcome-overlay')).toBeVisible();
});

test('démo Alex : Quitter la démo à mi-parcours restaure l\'état', async ({
  page,
}) => {
  await runOnboardingMinimal(page);
  await page.getByTestId('btn-start-demo-from-welcome').click();
  await page.getByTestId('btn-demo-start').click();

  // Avance de 2 étapes puis quitte
  await page.getByTestId('btn-tour-next').click();
  await page.getByTestId('btn-tour-next').click();
  await page.getByTestId('btn-exit-demo').click();

  await expect(page.getByTestId('btn-exit-demo')).toBeHidden();
  // Une relance redémarre à l'étape 1 (pas de reprise mi-parcours)
  await page.getByRole('link', { name: 'Accueil' }).click();
  await expect(page).toHaveURL(/\/programme$/);
  await page.getByTestId('btn-start-demo-from-welcome').click();
  await page.getByTestId('btn-demo-start').click();
  await expect(page.getByTestId('demo-tour-step-programme')).toBeVisible();
});

test('démo : pas de lancement auto en fin d\'onboarding, accessible via le bandeau (Conv #49)', async ({
  page,
}) => {
  await runOnboardingMinimal(page);
  // Conv #49 — la démo n'est PLUS auto-lancée en sortie d'onboarding : on
  // atterrit sur l'Accueil sans overlay.
  await expect(page.getByTestId('demo-welcome-overlay')).toBeHidden();
  // Elle reste accessible en un clic via le bandeau d'accueil.
  await page.getByTestId('btn-start-demo-from-welcome').click();
  await expect(page.getByTestId('demo-welcome-overlay')).toBeVisible();
  await page.getByTestId('btn-demo-start').click();
  await expect(page.getByTestId('demo-tour-step-programme')).toBeVisible();
});

test('démo Alex : relance depuis Profil > Aide', async ({ page }) => {
  await runOnboardingMinimal(page);

  await page.getByRole('link', { name: 'Profil' }).click();
  await expect(page).toHaveURL(/\/profil$/);
  await page.getByTestId('profil-open-aide').click();
  await expect(page.getByTestId('aide-tuto-demo')).toBeVisible();
  await page.getByTestId('btn-relaunch-demo').click();

  await expect(page.getByTestId('demo-welcome-overlay')).toBeVisible();
  await page.getByTestId('btn-demo-start').click();
  await expect(page.getByTestId('demo-tour-step-programme')).toBeVisible();
});
