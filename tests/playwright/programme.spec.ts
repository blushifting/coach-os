import { expect, test } from '@playwright/test';
import { doOneSetAndFinish, runOnboardingMinimal, startSession } from './_helpers';

/** L'accueil : le grand bouton, les deux tuiles, le calendrier du mois. */

const button = '[data-testid="btn-session"]';

test('accueil neuf : première séance, tuiles à zéro, mois en cours', async ({ page }) => {
  await runOnboardingMinimal(page);
  await expect(page.locator(button)).toContainText('Ma première séance');
  await expect(page.locator(button)).toContainText(/\d exercices, environ \d+\smin/);
  await expect(page.getByTestId('widget-volume')).toContainText('0/ 7');
  await expect(page.getByTestId('widget-progress')).toContainText('dès 4 séances sur un exercice');

  // Du 1er au dernier jour ; ni mois suivant, ni mois d'avant la première séance.
  const now = new Date();
  const length = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();
  await expect(page.locator('[data-testid^="day-"]')).toHaveCount(length);
  await expect(page.getByRole('button', { name: 'Mois suivant' })).toBeDisabled();
  await expect(page.getByRole('button', { name: 'Mois précédent' })).toBeDisabled();
});

test('le temps choisi recalcule la séance', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.locator(button).click();
  const exercises = page.getByTestId('session-exercises').locator('li');
  await page.getByTestId('time-90').click();
  await expect(page.getByTestId('time-90')).toHaveAttribute('aria-pressed', 'true');
  const long = await exercises.count();
  await page.getByTestId('time-30').click();
  await expect(page.getByTestId('time-90')).toHaveAttribute('aria-pressed', 'false');
  const short = await exercises.count();
  expect(short).toBeLessThan(long);

  await page.getByTestId('btn-start-session').click();
  await expect(page.locator('[data-testid^="exo-card-"]')).toHaveCount(short);
});

test('séance en cours, puis faite : le bouton la reprend, puis ouvre son bilan', async ({ page }) => {
  await runOnboardingMinimal(page);
  await startSession(page);
  await page.getByTestId('btn-back-to-programme').click();
  await expect(page.locator(button)).toContainText('Reprendre la séance');
  await expect(page.locator(button)).toContainText('0 série sur');
  await page.locator(button).click();
  await doOneSetAndFinish(page);
  await page.getByTestId('btn-back-programme').click();

  await expect(page.locator(button)).toContainText('Séance faite');
  await expect(page.locator(button)).toContainText('1 exercice, 1 série');
  await page.locator(button).click();
  await expect(page.getByTestId('summary-exercises').locator('li')).toHaveCount(1);
  // Relu : pas de bouton de fin, on revient par l'en-tête.
  await expect(page.getByTestId('btn-back-programme')).toHaveCount(0);
  await page.getByTestId('btn-back-home').click();

  // Le même bilan depuis le calendrier.
  await page.locator('[data-testid^="day-"][data-status="done"]').click();
  await expect(page).toHaveURL(/\/programme\/bilan\/\d{4}-\d{2}-\d{2}$/);
  await expect(page.getByTestId('summary-muscle-volume')).toBeVisible();
});

test('un jour sans séance n’a pas de bilan', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.goto('programme/bilan/2020-01-01');
  await expect(page.getByTestId('programme-page')).toBeVisible();
});

test('cycle-bilan : page accessible et affiche message vide si pas de bilan', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.goto('cycle-bilan');
  await expect(page.getByTestId('cycle-bilan-page')).toBeVisible();
  await expect(page.getByTestId('bilan-empty')).toBeVisible();
});
