import { expect, test } from '@playwright/test';
import { runOnboardingMinimal } from './_helpers';

/**
 * E2E runner séance — Conv #14b-1 (onglet "Séance" supprimé).
 *
 * Le démarrage passe par la feuille du jour (`PlanDaySheet`) :
 *  - tap sur aujourd'hui → « Nouvelle séance » (préremplie) → /seance/runner
 *  - cocher / saisir → "Terminer" → bilan
 *  - bouton « Retour à l'accueil » → /programme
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
  });
});

test('seance : depuis programme → runner → terminer → bilan → retour', async ({ page }) => {
  await runOnboardingMinimal(page);

  // 1re case "free-future" cliquable (typiquement aujourd'hui après onboarding).
  const future = page.locator('[data-testid^="day-"][data-status="free-future"]').first();
  await future.click();
  await expect(page.getByTestId('plan-day-sheet-content')).toBeVisible();

  // La séance du jour est proposée, puis ouverte par « Nouvelle séance ».
  await expect(page.getByTestId('day-exercises')).toBeVisible();
  await page.getByTestId('btn-new-session').click();
  await expect(page).toHaveURL(/\/seance\/runner$/);
  await expect(page.getByTestId('session-runner')).toBeVisible();
  await expect(page.getByTestId('session-progress')).toBeVisible();

  // Tout est replié au départ ; toucher le nom ouvre l'exercice.
  const firstSet = page.getByTestId('set-row-0').first();
  await expect(firstSet).toBeHidden();
  await page.getByTestId('btn-name-0').click();
  await expect(firstSet).toBeVisible();

  // Conv #16 : pour un fresh user post-onboarding, tous les exos sont en
  // mode calibration → les reps sont vides à l'init (la réserve, elle, démarre
  // à « 4+ » depuis le Bloc I). On renseigne les reps avant de cocher.
  await page.getByTestId('input-reps-0').first().fill('8');
  // Bloc I — le RPE garde un <input type=range> caché (a11y + e2e) sous le
  // curseur sur-mesure ; Playwright `fill` place la valeur directement.
  await page.getByTestId('rpe-slider-0').first().fill('7');

  // Valider la 1re série du 1er exo
  await page.getByTestId('toggle-done-0').first().click();
  await expect(page.getByTestId('set-row-0').first()).toHaveAttribute('data-done', 'true');

  // Terminer la séance → dialog de confirmation (Conv #15 vague 2)
  await page.getByTestId('btn-finish-session').click();
  await page.getByTestId('dialog-confirm').click();

  // État C : bilan (Conv #2x : la section PR a laissé place aux Plafonds).
  await expect(page.getByTestId('session-summary')).toBeVisible();
  await expect(page.getByTestId('summary-sets')).toBeVisible();
  await expect(page.getByTestId('summary-plafonds')).toBeVisible();

  // Retour à l'accueil
  await page.getByTestId('btn-back-programme').click();
  await expect(page).toHaveURL(/\/programme$/);
});

test('seance : détail exo affiche le nom + muscles', async ({ page }) => {
  await runOnboardingMinimal(page);
  const future = page.locator('[data-testid^="day-"][data-status="free-future"]').first();
  await future.click();
  await page.getByTestId('btn-new-session').click();
  await expect(page.getByTestId('session-runner')).toBeVisible();

  await page.getByTestId('btn-detail-0').click();
  await expect(page.getByTestId('exercise-detail-content')).toBeVisible();
});

test('seance : tout retirer, remettre les exercices suggérés', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.locator('[data-testid^="day-"][data-status="free-future"]').first().click();
  await page.getByTestId('btn-new-session').click();
  const cards = page.locator('[data-testid^="exo-card-"]');
  await expect(cards.first()).toBeVisible();
  const n = await cards.count();

  await page.getByTestId('btn-clear-session').click();
  await expect(cards).toHaveCount(0);
  await expect(page.getByTestId('empty-session')).toContainText('Séance vide');

  await page.getByTestId('btn-restore-session').click();
  await expect(cards).toHaveCount(n);
});

// Conv #27 (1.17.8) : le bouton « Sauter cette séance » a été retiré de
// l'UI — le test correspondant est supprimé.

test('seance : /seance ne reste pas /seance (redirect compat)', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.goto('seance');
  // Selon que le store rehydrate avant le 1er render, on tombe sur /programme
  // (cas nominal) ou /welcome (state transitoirement null). Dans les deux cas,
  // /seance n'est plus une route active après le redirect du router.
  await expect(page).not.toHaveURL(/\/seance$/);
});

test('seance : à l’échec le curseur affiche 0, et une case touchée se remplace', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.locator('[data-testid^="day-"][data-status="free-future"]').first().click();
  await page.getByTestId('btn-new-session').click();
  await page.getByTestId('btn-name-0').click();

  await page.getByTestId('rpe-slider-0').first().fill('10');
  await expect(page.getByTestId('rpe-value-0').first()).toHaveText('0');
  await expect(page.getByTestId('set-row-0').first()).toContainText('ÉCHEC');

  // Le chiffre tapé remplace l'ancien ; un chiffre de trop est ignoré.
  const reps = page.getByTestId('input-reps-0').first();
  await reps.fill('8');
  await page.getByTestId('btn-name-0').focus();
  await reps.click();
  await page.keyboard.type('12');
  await expect(reps).toHaveValue('12');
  await page.keyboard.type('5');
  await expect(reps).toHaveValue('12');
});

test('seance : un exercice qui vient de se replier ne se rouvre pas au toucher suivant', async ({
  page,
}) => {
  await runOnboardingMinimal(page);
  await page.locator('[data-testid^="day-"][data-status="free-future"]').first().click();
  await page.getByTestId('btn-new-session').click();
  const card = page.getByTestId('exo-card-0');
  const name = page.getByTestId('btn-name-0');
  await name.click();
  const n = await card.locator('[data-testid^="set-row-"]').count();
  await card.getByTestId('input-reps-0').fill('8');
  for (let i = 0; i < n; i++) await card.getByTestId(`toggle-done-${i}`).click();
  await name.click();
  await expect(name).toHaveAttribute('aria-expanded', 'false');
  // Passé le délai, il se rouvre normalement.
  await page.waitForTimeout(1100);
  await name.click();
  await expect(name).toHaveAttribute('aria-expanded', 'true');
});
