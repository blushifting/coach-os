import { expect, test } from '@playwright/test';
import { doOneSetAndFinish, runOnboardingMinimal, startSession } from './_helpers';

/** Onglet Progrès : Volume (7 jours ou 4 semaines, curseur), Force et Statistiques. */

test('trois onglets, et l’état vide de chacun', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.getByRole('link', { name: 'Progrès', exact: true }).click();
  await expect(page.getByTestId('progres-tabs').getByRole('tab')).toHaveText([
    'Volume',
    'Force',
    'Statistiques',
  ]);

  // Sans séance : les barres à zéro, et rien à remonter.
  await expect(page.getByTestId('volume-silhouette')).toBeVisible();
  await expect(page.getByTestId('volume-muscle-pectoraux')).toContainText('0 / 10');
  await expect(page.getByTestId('volume-slider')).toBeDisabled();

  await page.getByTestId('tab-force').click();
  await expect(page.getByTestId('force-empty')).toBeVisible();
  await expect(page.getByTestId('progres-range').getByRole('button')).toHaveCount(3);

  await page.getByTestId('tab-stats').click();
  await expect(page.getByTestId('stats-empty')).toBeVisible();
  await expect(page.getByTestId('stats-slider')).toBeDisabled();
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
  const muscle = page
    .locator('[data-testid="volume-silhouette"] [data-muscle="pectoraux"] path')
    .first();
  await muscle.click();
  await expect(row).toHaveAttribute('data-selected', 'true');
  await muscle.click();
  await expect(row).not.toHaveAttribute('data-selected', 'true');
});

test('statistiques : la ligne de l’accueil les ouvre, la période et le curseur les changent', async ({
  page,
}) => {
  // Une séance il y a quarante jours, une aujourd'hui.
  await page.clock.setFixedTime(new Date(2026, 5, 10, 12));
  await runOnboardingMinimal(page);
  await startSession(page);
  await doOneSetAndFinish(page);
  await page.clock.setFixedTime(new Date(2026, 6, 20, 12));
  await page.goto('programme');
  await expect(page.getByTestId('widget-stats')).toContainText('0séance');
  await startSession(page);
  await doOneSetAndFinish(page);
  await page.goto('programme');
  await expect(page.getByTestId('widget-stats')).toContainText('1séance');
  await page.getByTestId('widget-stats').click();

  const total = page.getByTestId('stats-total');
  const sets = page.getByTestId('stats-sets');
  await expect(page.getByTestId('stats-range')).toHaveText('du 10 juin au 20 juillet');
  await expect(total).toHaveText('2');
  await expect(sets).toHaveText('2séries');
  await expect(page.getByTestId('stats-reps')).toHaveText('16reps');
  await expect(page.getByTestId('stats-force')).toContainText('dès 4 séances sur un exercice');

  await page.getByTestId('stats-period-28').click();
  await expect(page.getByTestId('stats-range')).toHaveText('du 23 juin au 20 juillet');
  await expect(sets).toHaveText('1série');
  await expect(total).toHaveText('2');

  await page.getByTestId('stats-slider').fill('0');
  await expect(total).toHaveText('1');
  await page.getByTestId('stats-slider').fill('35');
  await expect(page.getByTestId('stats-no-session')).toBeVisible();

  // La période reste en bas de l'écran, contre la barre d'onglets, à tout moment.
  await page.getByTestId('stats-period-all').click();
  const gap = () =>
    page.evaluate(() => {
      const main = document.querySelector('main')!.getBoundingClientRect();
      const bar = document.querySelector('[data-testid="stats-period"]')!.getBoundingClientRect();
      return Math.round(main.bottom - bar.bottom);
    });
  await expect.poll(gap).toBe(0);
  await page.locator('main').evaluate((m) => m.scrollTo(0, m.scrollHeight));
  await expect.poll(gap).toBe(0);
});
