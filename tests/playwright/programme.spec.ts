import { expect, test } from '@playwright/test';
import { runOnboardingMinimal } from './_helpers';

/**
 * E2E Onglet Programme — Conv #5a (helper Séance 0 retiré post-#12a).
 *
 * Parcours :
 *  - onboarding full-body custom + équip gym → /programme direct
 *  - vérifier widgets + calendrier 5×7 + ouverture sheet "Planifier"
 *  - tester /cycle-bilan en standalone (aucun bilan)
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

test('programme : widgets + calendrier 5×7 + sheet planifier', async ({ page }) => {
  await runOnboardingMinimal(page);

  // Dashboard rendu
  await expect(page.getByTestId('programme-page')).toBeVisible();
  await expect(page.getByTestId('programme-widgets')).toBeVisible();

  // Les 4 tuiles sont présentes
  await expect(page.getByTestId('widget-streak')).toBeVisible();
  await expect(page.getByTestId('widget-cycle')).toBeVisible();
  await expect(page.getByTestId('widget-week-volume')).toBeVisible();
  await expect(page.getByTestId('widget-last-record')).toContainText('Pas encore de record');

  // « Volume hebdo » ouvre Progrès › Volume, sans flèche pour le signaler.
  await page.getByTestId('widget-week-volume').click();
  await expect(page.getByTestId('volume-view')).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId('programme-widgets')).toBeVisible();

  // Calendrier 5 semaines × 7 jours
  await expect(page.getByTestId('condensed-calendar')).toBeVisible();
  for (let w = 1; w <= 5; w++) {
    await expect(page.getByTestId(`week-row-${w}`)).toBeVisible();
  }
  // 35 cases au total
  const cells = page.locator('[data-testid^="day-"]');
  await expect(cells).toHaveCount(35);

  // Au début d'un cycle fresh, le cycle n'est pas terminé : pas de bandeau.
  await expect(page.getByTestId('cycle-finished-banner')).toHaveCount(0);

  // Tap sur la première case de la semaine 1 ouvre la sheet
  const firstCell = page.locator('[data-testid^="day-"]').first();
  await firstCell.click();
  await expect(page.getByTestId('plan-day-sheet-content')).toBeVisible();

  // Fermer la sheet
  await page.getByRole('button', { name: 'Fermer' }).click();
  await expect(page.getByTestId('plan-day-sheet-content')).toHaveCount(0);
});

test('calendrier : prévoir un jour, voir son contenu prévisionnel, ne plus le prévoir', async ({ page }) => {
  await runOnboardingMinimal(page);
  // Le 2e jour libre à venir (le 1er est aujourd'hui).
  await page.locator('[data-testid^="day-"][data-status="free-future"]').nth(1).click();
  await page.getByTestId('btn-note-day').click();
  await expect(page.getByTestId('day-forecast')).toContainText('Contenu prévisionnel');
  await page.getByTestId('btn-unnote-day').click();
  await expect(page.getByTestId('btn-note-day')).toBeVisible();
});

test('cycle-bilan : page accessible et affiche message vide si pas de bilan', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.goto('cycle-bilan');
  await expect(page.getByTestId('cycle-bilan-page')).toBeVisible();
  await expect(page.getByTestId('bilan-empty')).toBeVisible();
});
