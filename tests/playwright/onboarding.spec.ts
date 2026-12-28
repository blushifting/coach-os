import { expect, test } from '@playwright/test';
import { clickThroughOnboarding } from './_helpers';

/**
 * Onboarding (recherche/17, §2.6) : poids → muscles à développer → à entretenir
 * (ou carte du préset) → carte de départ → un écran par muscle, fin ; ou, par le
 * bouton discret, nombre de séances et construction du programme.
 */

test.beforeEach(async ({ context }) => {
  await context.clearCookies();
  await context.addInitScript(() => {
    try {
      indexedDB.deleteDatabase('coach-os-db');
    } catch {
      /* noop */
    }
  });
});

const step = (page: import('@playwright/test').Page) => page.getByTestId('onboarding-page');

test('mode Kotsh : préset, exercices par défaut, fin estimée → /programme', async ({ page }) => {
  await page.goto('onboarding');
  await expect(step(page)).toHaveAttribute('data-step', 'weight');
  await expect(page.getByTestId('weight-dial')).toBeVisible();
  await page.getByTestId('btn-next').click();

  await expect(step(page)).toHaveAttribute('data-step', 'develop');
  await page.getByTestId('preset-default').click();
  await expect(step(page)).toHaveAttribute('data-step', 'preset');
  await expect(page.getByTestId('preset-card')).toBeVisible();
  await page.getByTestId('btn-next').click();

  await expect(step(page)).toHaveAttribute('data-step', 'start');
  await expect(page.getByTestId('btn-next')).toHaveText('Choisir mes exercices');
  await page.getByTestId('btn-next').click();

  // Premier muscle : rien de coché, le bouton propose le choix par défaut.
  await expect(step(page)).toHaveAttribute('data-step', 'muscle:pectoraux');
  await expect(page.getByTestId('btn-next')).toHaveText('Choix par défaut');
  await page.getByTestId('choice-pec_deck').click();
  await expect(page.getByTestId('btn-next')).toHaveText('Suivant');

  await clickThroughOnboarding(page);
});

test("garde-fou : impossible d'avancer sans muscle à développer", async ({ page }) => {
  await page.goto('onboarding');
  await page.getByTestId('btn-next').click();
  await page.getByTestId('btn-next').click();
  await expect(step(page)).toHaveAttribute('data-step', 'develop');
  await expect(page.getByTestId('onboarding-error')).toBeVisible();
});

test("conseils d'équilibre : « Ajouter » les met à entretenir", async ({ page }) => {
  await page.goto('onboarding');
  await page.getByTestId('btn-next').click();
  await page.getByTestId('muscle-pectoraux').click();
  await page.getByTestId('btn-next').click();

  await expect(page.getByTestId('balance-advice')).toBeVisible();
  await page.getByTestId('balance-accept').click();
  await expect(page.getByTestId('muscle-dos_largeur')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('balance-advice')).toHaveCount(0);
});

test('laisser un muscle de côté, puis choix par défaut pour tous les suivants', async ({ page }) => {
  await page.goto('onboarding');
  await page.getByTestId('btn-next').click();
  await page.getByTestId('preset-default').click();
  await page.getByTestId('btn-next').click();
  await page.getByTestId('btn-next').click();

  await expect(step(page)).toHaveAttribute('data-step', 'muscle:pectoraux');
  await page.getByTestId('choice-aside').click();
  await expect(step(page)).not.toHaveAttribute('data-step', 'muscle:pectoraux');
  await page.getByTestId('btn-secondary').click();
  await expect(step(page)).toHaveAttribute('data-step', 'end');
  await page.getByTestId('btn-next').click();

  await expect(page).toHaveURL(/\/programme$/);
  await page.getByRole('link', { name: 'Profil' }).click();
  await expect(page.getByTestId('profil-goal-summary-pectoraux')).toHaveCount(0);
});

test('bouton retour à chaque carte', async ({ page }) => {
  await page.goto('onboarding');
  await expect(page.getByTestId('btn-prev')).toBeDisabled();
  await page.getByTestId('btn-next').click();
  await page.getByTestId('preset-default').click();
  await expect(step(page)).toHaveAttribute('data-step', 'preset');
  await page.getByTestId('btn-prev').click();
  await expect(step(page)).toHaveAttribute('data-step', 'develop');
  await expect(page.getByTestId('muscle-pectoraux')).toHaveAttribute('aria-pressed', 'true');
  await page.getByTestId('btn-prev').click();
  await expect(step(page)).toHaveAttribute('data-step', 'weight');
});

test('mode programme : séances vides + jauges → ajout exo → /programme', async ({ page }) => {
  await page.goto('onboarding');
  await page.getByTestId('btn-next').click();
  await page.getByTestId('preset-default').click();
  await page.getByTestId('btn-next').click();

  await expect(step(page)).toHaveAttribute('data-step', 'start');
  await page.getByTestId('btn-secondary').click();
  await expect(step(page)).toHaveAttribute('data-step', 'sessions');
  await page.getByTestId('btn-next').click();

  await expect(page.getByTestId('program-builder')).toBeVisible();
  await expect(page.getByTestId('volume-gauges')).toBeVisible();
  await page.getByTestId('btn-add-0').click();
  await page.locator('[data-testid^="add-exercises-pick-"]').first().click();
  await page.getByTestId('add-exercises-done').click();

  await page.getByTestId('btn-next').click();
  await expect(page).toHaveURL(/\/programme$/);
});
