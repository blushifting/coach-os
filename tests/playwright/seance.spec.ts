import { expect, test } from '@playwright/test';
import { runOnboardingMinimal, startSession } from './_helpers';

/**
 * E2E runner séance — Conv #14b-1 (onglet "Séance" supprimé).
 *
 * Le démarrage passe par le grand bouton de l'accueil :
 *  - feuille de la séance → « Commencer » → /seance/runner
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

  // La séance du jour est proposée, puis ouverte par « Commencer ».
  await page.getByTestId('btn-session').click();
  await expect(page.getByTestId('session-exercises')).toBeVisible();
  await page.getByTestId('btn-start-session').click();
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

  // Le bilan, à sa propre adresse.
  await expect(page).toHaveURL(/\/programme\/bilan\//);
  await expect(page.getByTestId('session-summary')).toBeVisible();
  await expect(page.getByTestId('summary-sets')).toBeVisible();
  await expect(page.getByTestId('summary-plafonds')).toBeVisible();

  // Retour à l'accueil
  await page.getByTestId('btn-back-programme').click();
  await expect(page).toHaveURL(/\/programme$/);
});

test('seance : détail exo affiche le nom + muscles', async ({ page }) => {
  await runOnboardingMinimal(page);
  await startSession(page);

  await page.getByTestId('btn-detail-0').click();
  await expect(page.getByTestId('exercise-detail-content')).toBeVisible();
});

test('seance : tout retirer, remettre les exercices suggérés', async ({ page }) => {
  await runOnboardingMinimal(page);
  await startSession(page);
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
  await startSession(page);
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
  await startSession(page);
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

test('seance : un exercice facultatif s’ajoute, ouvert, et quitte la liste', async ({ page }) => {
  await runOnboardingMinimal(page);
  await startSession(page);
  const extras = page.getByTestId('session-extras').locator('li');
  const cards = page.locator('[data-testid^="exo-card-"]');
  const [before, n] = [await extras.count(), await cards.count()];
  expect(before).toBeGreaterThan(0);
  await extras.first().getByRole('button').click();
  await expect(cards).toHaveCount(n + 1);
  await expect(extras).toHaveCount(before - 1);
  await expect(page.getByTestId(`btn-name-${n}`)).toHaveAttribute('aria-expanded', 'true');
});

test('seance : un exercice glisse par sa poignée, avec ses séries cochées', async ({ page }) => {
  await runOnboardingMinimal(page);
  await startSession(page);
  const order = () =>
    page
      .locator('[data-testid^="exo-card-"]')
      .evaluateAll((cards) => cards.map((c) => c.getAttribute('data-exercise-id')));
  const [first, second, third, ...rest] = await order();

  // Une série cochée sur le premier, puis tout est replié.
  const body = page.locator(`[data-exercise-id="${first}"]`).getByTestId('set-row-0');
  await page.getByTestId('btn-name-0').click();
  await page.getByTestId('input-reps-0').first().fill('8');
  await page.getByTestId('rpe-slider-0').first().fill('8');
  await page.getByTestId('toggle-done-0').first().click();
  await page.getByTestId('btn-name-0').click();
  await expect(body).toBeHidden();

  /** Attrape la poignée `from` et l'amène à la hauteur `y`, sans lâcher. */
  async function drag(from: number, y: number) {
    const handle = page.getByTestId(`btn-move-${from}`);
    await handle.scrollIntoViewIfNeeded();
    const box = (await handle.boundingBox())!;
    const x = box.x + box.width / 2;
    await page.mouse.move(x, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(x, y, { steps: 10 });
  }

  // Le troisième passe en tête ; la série cochée suit son exercice.
  await drag(2, (await page.getByTestId('exo-card-0').boundingBox())!.y + 10);
  await page.mouse.up();
  await expect.poll(order).toEqual([third, first, second, ...rest]);
  await expect(page.getByTestId('exo-card-1')).toContainText('1/');
  await expect(page.getByTestId('exo-card-0')).toContainText('0/');

  // Au clavier, et la poignée reste sélectionnée.
  await page.getByTestId('btn-move-0').focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(order).toEqual([first, third, second, ...rest]);
  await expect(page.getByTestId('btn-move-1')).toBeFocused();

  // Un simple toucher du logo ne fait rien.
  await page.getByTestId('btn-move-0').click();
  await expect.poll(order).toEqual([first, third, second, ...rest]);

  // Premier déplié, page défilée : le troisième monte jusqu'en haut.
  await page.getByTestId('btn-name-0').click();
  await expect(body).toBeVisible();
  await page.waitForTimeout(400);
  const main = page.locator('main');
  await main.evaluate((m) => m.scrollTo(0, 500));
  await drag(2, 70);
  // Pendant le geste, tout est replié : on voit où l'on pose.
  await expect(body).toBeHidden();
  await expect.poll(() => main.evaluate((m) => m.scrollTop)).toBe(0);
  await page.mouse.up();
  // Lâché : l'exercice ouvert se rouvre, et aucune carte ne garde de hauteur figée.
  await expect(body).toBeVisible();
  await expect
    .poll(() =>
      page.locator('[data-testid="session-runner"] li').evaluateAll((cards) =>
        cards.every((c) => !(c as HTMLElement).style.height && c.getAnimations().length === 0),
      ),
    )
    .toBe(true);
  await expect.poll(order).toEqual([second, first, third, ...rest]);
  await expect(page.getByTestId('exo-card-1')).toContainText('1/');
});
