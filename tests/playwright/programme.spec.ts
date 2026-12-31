import { expect, test } from '@playwright/test';
import { doOneSetAndFinish, runOnboardingMinimal, startSession } from './_helpers';

/** L'accueil : les progrès, le grand bouton, le calendrier du mois. */

const button = '[data-testid="btn-session"]';

test('accueil neuf : première séance, progrès à zéro, mois en cours', async ({ page }) => {
  await runOnboardingMinimal(page);
  await expect(page.locator(button)).toContainText('Ma première séance');
  await expect(page.locator(button)).toHaveText('Ma première séance');
  await expect(page.getByTestId('widget-volume')).toContainText('0 / 7');
  await expect(page.getByTestId('widget-progress')).toContainText('dès 4 séances sur un exercice');
  await expect(page.getByTestId('widget-stats')).toContainText('0séance');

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

test('séance en cours, puis faite : le bouton la reprend, puis ouvre son bilan', async ({
  page,
}) => {
  await runOnboardingMinimal(page);
  await startSession(page);
  await page.getByTestId('btn-back-to-programme').click();
  await expect(page.locator(button)).toContainText('Reprendre la séance');
  await expect(page.locator(button)).toContainText('0 série sur');
  await page.locator(button).click();
  await doOneSetAndFinish(page);
  await page.getByTestId('btn-back-programme').click();

  await expect(page.locator(button)).toContainText('Séance faite');
  await expect(page.locator(button)).toHaveText('Séance faiteVoir le bilan');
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

test('un ancien lien vers un bilan de cycle mène à Progrès', async ({ page }) => {
  await runOnboardingMinimal(page);
  await page.goto('cycle-bilan?cycle=1');
  await expect(page).toHaveURL(/\/progres$/);
  await expect(page.getByTestId('volume-view')).toBeVisible();
});

test('muscles toujours sautés : la question sur les objectifs, puis « Oui »', async ({ page }) => {
  // Trois séances de suite où seul le premier exercice est fait.
  await page.clock.setFixedTime(new Date(2026, 5, 1, 12));
  await runOnboardingMinimal(page);
  for (const day of [1, 3, 5]) {
    await page.clock.setFixedTime(new Date(2026, 5, day, 12));
    await page.goto('programme');
    await expect(page.getByTestId('goals-question')).toHaveCount(0);
    await startSession(page);
    await doOneSetAndFinish(page);
  }
  await page.clock.setFixedTime(new Date(2026, 5, 7, 12));
  await page.goto('programme');
  const card = page.getByTestId('goals-question');
  await expect(card).toHaveAttribute('data-reason', 'skipped');
  await expect(card).toContainText(/[Tt]oujours/);
  // Elle prend la place des progrès, et le calendrier ne bouge pas.
  await expect(page.getByTestId('programme-widgets')).toBeHidden();
  const calendarTop = async () => (await page.getByTestId('month-calendar').boundingBox())!.y;
  await page.waitForTimeout(500); // la page a fini d'entrer
  const before = await calendarTop();
  // La question comprise, l'accueil tient dans l'écran, même petit.
  for (const height of [640, 780]) {
    await page.setViewportSize({ width: 360, height });
    await expect
      .poll(() => page.locator('main').evaluate((m) => m.scrollHeight - m.clientHeight))
      .toBe(0);
  }
  // Petit téléphone : un texte plus long ne recouvre pas le grand bouton.
  await page.setViewportSize({ width: 320, height: 640 });
  const box = async (id: string) => (await page.getByTestId(id).boundingBox())!;
  const question = await box('goals-question');
  expect(question.y + question.height).toBeLessThan((await box('btn-session')).y);
  await page.setViewportSize({ width: 390, height: 844 });

  // « Modifier » ouvre les objectifs ; abandonner ramène à la question.
  await page.getByTestId('btn-goals-change').click();
  await expect(page.getByTestId('onboarding-page')).toHaveAttribute('data-step', 'develop');
  await page.getByTestId('btn-cancel-restart').click();
  await page.getByTestId('dialog-confirm').click();
  await expect(card).toBeVisible();

  await page.getByTestId('btn-goals-keep').click();
  await expect(card).toHaveCount(0);
  await expect(page.getByTestId('programme-widgets')).toBeVisible();
  expect(await calendarTop()).toBe(before);
  await page.reload();
  await expect(page.getByTestId('btn-session')).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('l’accueil remplit l’écran, ni plus ni moins, quel que soit le mois', async ({ page }) => {
  await page.clock.setFixedTime(new Date(2026, 7, 3, 12));
  await runOnboardingMinimal(page);
  await startSession(page);
  await doOneSetAndFinish(page);
  // Février 2027 tient en 4 semaines ; en remontant, on passe par 5, puis 6 en août 2026.
  await page.clock.setFixedTime(new Date(2027, 1, 10, 12));
  for (const size of [
    { width: 360, height: 640 },
    { width: 375, height: 667 },
    { width: 360, height: 780 },
    { width: 390, height: 844 },
    { width: 412, height: 915 },
  ]) {
    await page.setViewportSize(size);
    await page.goto('programme');
    await expect(page.getByTestId('month-calendar')).toBeVisible();
    await page.waitForTimeout(500);
    const read = () =>
      page.evaluate(() => {
        const main = document.querySelector('main')!;
        const box = (id: string) =>
          document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect();
        const calendar = box('month-calendar');
        return {
          // Marge du bas de la page : 16 px.
          left: Math.round(main.getBoundingClientRect().bottom - 16 - calendar.bottom),
          overflow: main.scrollHeight - main.clientHeight,
          top: Math.round(calendar.top),
        };
      });
    const first = await read();
    expect(first).toMatchObject({ left: 0, overflow: 0 });
    const weeks = new Set<number>();
    for (let i = 0; i < 6; i++) {
      await page.getByRole('button', { name: 'Mois précédent' }).click();
      expect(await read()).toEqual(first);
      weeks.add(
        await page
          .getByTestId('month-calendar')
          .locator('[data-testid^="day-"]')
          .evaluateAll(
            (days) => new Set(days.map((d) => Math.round(d.getBoundingClientRect().top))).size,
          ),
      );
    }
    expect([...weeks].sort()).toEqual([5, 6]);
  }
});

test('entrer dans une séance glisse par la droite, en revenir par la gauche', async ({ page }) => {
  await runOnboardingMinimal(page);
  await startSession(page);
  await expect(page.getByTestId('seance-page')).toHaveClass(/animate-card-in-right/);
  await page.getByTestId('btn-back-to-programme').click();
  await expect(page.locator('.motion-safe\\:animate-card-in-left')).toHaveCount(1);
  // « Reprendre » : le même passage.
  await page.locator(button).click();
  await expect(page.getByTestId('seance-page')).toHaveClass(/animate-card-in-right/);
});
