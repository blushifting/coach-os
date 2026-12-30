import { expect, type Locator, type Page } from '@playwright/test';

/**
 * Onboarding minimal, mode Kotsh : poids par défaut, préset full-body, aucun
 * exercice coché (chaque écran prend l'exercice par défaut), puis l'accueil. Les
 * bulles des premiers pas sont tues, sauf `guide` : elles couvriraient des boutons.
 */
export async function runOnboardingMinimal(page: Page, { guide = false } = {}): Promise<void> {
  if (!guide) {
    await page.addInitScript(() => {
      const seen = ['session', 'summary', 'home', 'volume'];
      if (localStorage.getItem('coach-os.first-steps') === null)
        localStorage.setItem('coach-os.first-steps', JSON.stringify({ seen, replay: [] }));
    });
  }
  await page.goto('onboarding');
  await page.getByTestId('btn-next').click(); // poids
  await page.getByTestId('preset-default').click(); // mène à la carte du préset
  await clickThroughOnboarding(page);
}

/** De l'accueil à la séance du jour : le grand bouton, puis « Commencer ». */
export async function startSession(page: Page): Promise<void> {
  await page.getByTestId('btn-session').click();
  await page.getByTestId('btn-start-session').click();
  await expect(page.getByTestId('session-runner')).toBeVisible();
}

/**
 * Fait une série d'un exercice ouvert. Le premier jour, la personne choisit sa charge
 * et touche au curseur : sans l'un ou l'autre, la coche ne valide pas.
 */
export async function doSet(card: Locator, set = 0, { load = '20', reps = '8', rpe = '8' } = {}) {
  await card.getByTestId(`input-load-${set}`).fill(load);
  await card.getByTestId(`input-reps-${set}`).fill(reps);
  await card.getByTestId(`rpe-slider-${set}`).fill(rpe);
  await card.getByTestId(`toggle-done-${set}`).click();
}

/** Coche la première série du premier exercice, puis termine la séance. */
export async function doOneSetAndFinish(page: Page): Promise<void> {
  await page.getByTestId('btn-name-0').click();
  await doSet(page.getByTestId('exo-card-0'));
  await page.getByTestId('btn-finish-session').click();
  await page.getByTestId('dialog-confirm').click();
  await expect(page.getByTestId('session-summary')).toBeVisible();
}

/** Avance carte après carte jusqu'à la sortie de l'onboarding. */
export async function clickThroughOnboarding(page: Page): Promise<void> {
  const onboarding = page.getByTestId('onboarding-page');
  for (let i = 0; i < 30 && (await onboarding.count()) > 0; i++) {
    const step = await onboarding.getAttribute('data-step');
    await page.getByTestId('btn-next').click();
    // « Choix par défaut » laisse voir la coche une demi-seconde avant de passer.
    await expect(onboarding.or(page.getByTestId('programme-page'))).not.toHaveAttribute(
      'data-step',
      step ?? '',
    );
  }
  await expect(page).toHaveURL(/\/programme$/);
}

/**
 * Init script à passer à `context.addInitScript({ content: ... })` dans un
 * `beforeEach` : vide la DB IndexedDB + localStorage.
 */
export function clearDbInitScript(): string {
  return `
    try { indexedDB.deleteDatabase('coach-os'); } catch (e) {}
    try { indexedDB.deleteDatabase('coach-os-db'); } catch (e) {}
    try { localStorage.clear(); } catch (e) {}
  `;
}
