import { expect, test, type Page } from '@playwright/test';
import { runOnboardingMinimal } from './_helpers';

/**
 * Séance résiliente : fermer l'app en pleine séance ne perd rien, l'écran reste
 * allumé, et une séance oubliée se retrouve un autre jour. Ici, pas de base
 * vidée au chargement : chaque test a son propre navigateur vierge.
 */

/** Ouvre la séance du jour et coche la première série du premier exercice. */
async function startAndCheckOneSet(page: Page): Promise<void> {
  await runOnboardingMinimal(page);
  await page.locator('[data-testid^="day-"][data-status="free-future"]').first().click();
  await page.getByTestId('btn-new-session').click();
  await page.getByTestId('btn-name-0').click();
  await page.getByTestId('input-reps-0').first().fill('8');
  await page.getByTestId('rpe-slider-0').first().fill('8');
  await page.getByTestId('toggle-done-0').first().click();
  await expect(page.getByTestId('set-row-0').first()).toHaveAttribute('data-done', 'true');
}

test('recharger la page en pleine séance garde les séries cochées', async ({ page }) => {
  await startAndCheckOneSet(page);
  await page.reload();
  await expect(page).toHaveURL(/\/seance\/runner$/);
  await expect(page.getByTestId('set-row-0').first()).toHaveAttribute('data-done', 'true');
  await expect(page.getByTestId('input-reps-0').first()).toHaveValue('8');
});

test('l’écran reste allumé pendant la séance, et seulement pendant', async ({ page }) => {
  await page.addInitScript(() => {
    const held = { count: 0 };
    (window as unknown as { held: typeof held }).held = held;
    Object.defineProperty(navigator, 'wakeLock', {
      value: {
        request: async () => {
          held.count += 1;
          const lock = {
            released: false,
            release: async () => {
              if (!lock.released) held.count -= 1;
              lock.released = true;
            },
          };
          return lock;
        },
      },
    });
  });
  const held = () => page.evaluate(() => (window as unknown as { held: { count: number } }).held.count);
  await startAndCheckOneSet(page);
  expect(await held()).toBe(1);
  await page.getByTestId('btn-back-to-programme').click();
  await expect(page.getByTestId('programme-page')).toBeVisible();
  expect(await held()).toBe(0);
});

test('séance oubliée : reprise, puis enregistrée à sa date', async ({ page }) => {
  await startAndCheckOneSet(page);
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 86_400_000));
  await page.goto('programme');
  const dialog = page.getByRole('dialog', { name: /pas terminée$/ });
  await expect(dialog).toContainText('1 série');

  await page.getByTestId('unfinished-resume').click();
  await expect(page.getByTestId('set-row-0').first()).toHaveAttribute('data-done', 'true');
  await page.getByTestId('btn-back-to-programme').click();

  await expect(dialog).toBeVisible();
  await page.getByTestId('dialog-confirm').click();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId('completed-session-rollup')).toBeVisible();
});

test('séance oubliée : la supprimer demande confirmation', async ({ page }) => {
  await startAndCheckOneSet(page);
  await page.clock.setFixedTime(new Date(Date.now() + 2 * 86_400_000));
  await page.goto('programme');
  await page.getByTestId('dialog-cancel').click();
  await expect(page.getByRole('dialog', { name: /^Supprimer la séance/ })).toBeVisible();
  await page.getByTestId('dialog-confirm').click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.reload();
  await expect(page.getByTestId('programme-page')).toBeVisible();
  await expect(page.getByRole('dialog')).toBeHidden();
});
