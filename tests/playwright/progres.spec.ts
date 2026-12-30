import { expect, test } from '@playwright/test';
import { doOneSetAndFinish, runOnboardingMinimal, startSession } from './_helpers';

/** Onglet Progrès : Volume (7 jours ou 4 semaines, curseur) et Force. */

test('deux onglets, et l’état vide de chacun', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.getByRole('link', { name: 'Progrès', exact: true }).click();
  await expect(page.getByTestId('progres-tabs').getByRole('tab')).toHaveText(['Volume', 'Force']);

  // Sans séance : les barres à zéro, et rien à remonter.
  await expect(page.getByTestId('volume-silhouette')).toBeVisible();
  await expect(page.getByTestId('volume-muscle-pectoraux')).toContainText('0 / 10');
  await expect(page.getByTestId('volume-slider')).toBeDisabled();

  await page.getByTestId('tab-force').click();
  await expect(page.getByTestId('force-empty')).toBeVisible();
  await expect(page.getByTestId('progres-range').getByRole('button')).toHaveCount(3);
});

test('volume : le curseur remonte jusqu’à la première séance', async ({ page }) => {
  // Une séance il y a dix jours, puis retour à aujourd'hui.
  const today = new Date(2026, 5, 20, 12);
  await page.clock.setFixedTime(new Date(2026, 5, 10, 12));
  await runOnboardingMinimal(page);
  await startSession(page);
  await doOneSetAndFinish(page);
  await page.clock.setFixedTime(today);
  await page.goto('progres');

  const pecs = page.getByTestId('volume-muscle-pectoraux');
  await expect(page.getByTestId('volume-period-title')).toHaveText('7 derniers jours');
  await expect(page.getByTestId('volume-period-range')).toHaveText('du 14 au 20 juin');
  await expect(pecs).toContainText('0 / 10');

  await page.getByTestId('volume-slider').fill('0');
  await expect(page.getByTestId('volume-period-title')).toHaveText('7 jours');
  await expect(page.getByTestId('volume-period-range')).toHaveText('du 4 au 10 juin');
  await expect(pecs).toContainText('1 / 10');
  await expect(page.getByRole('button', { name: 'Jour précédent' })).toBeDisabled();

  // Onze jours d'historique : la moyenne porte sur ces onze jours.
  await page.getByTestId('volume-slider').fill('10');
  await page.getByTestId('volume-period-28').click();
  await expect(page.getByTestId('volume-period-title')).toHaveText('Moyenne par semaine');
  await expect(page.getByTestId('volume-period-range')).toHaveText('du 10 au 20 juin');
  await expect(pecs).toContainText('0,6 / 10');

  // Toucher un muscle encadre sa ligne ; le retoucher l'enlève.
  const row = page.locator('[data-row="pectoraux"]');
  const muscle = page.locator('[data-testid="volume-silhouette"] [data-muscle="pectoraux"] path').first();
  await muscle.click();
  await expect(row).toHaveAttribute('data-selected', 'true');
  await muscle.click();
  await expect(row).not.toHaveAttribute('data-selected', 'true');
});
