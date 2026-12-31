import { expect, test, type Page } from '@playwright/test';
import { runOnboardingMinimal, startSession } from './_helpers';

/**
 * Les bulles des premiers pas : elles se fixent sur le bon élément sans le
 * couvrir, glissent d'un élément au suivant, se relisent (flèche, logo « ? », aide)
 * et ne reviennent pas d'elles-mêmes une fois lues.
 */

const bubble = (page: Page) => page.getByTestId('guide-bubble');

/** La bulle porte ce titre, son anneau entoure la cible, elle ne la couvre pas. */
async function expectBubbleOn(page: Page, title: string, target: string): Promise<void> {
  await expect(bubble(page)).toContainText(title);
  await expect
    .poll(() =>
      page.evaluate((selector) => {
        const box = (s: string) => document.querySelector(s)?.getBoundingClientRect();
        const t = box(selector);
        const ring = box('[data-testid="guide-ring"]');
        const b = box('[data-testid="guide-bubble"]');
        const main = box('main');
        if (!t || !ring || !b || !main) return 'absent';
        const centre = (r: DOMRect) => [r.left + r.width / 2, r.top + r.height / 2] as const;
        const [tx, ty] = centre(t);
        const [rx, ry] = centre(ring);
        if (Math.abs(tx - rx) > 2 || Math.abs(ty - ry) > 2) return 'anneau à côté';
        if (b.top < t.bottom && b.bottom > t.top) return 'cible couverte';
        if (b.left < 0 || b.right > innerWidth) return 'rognée sur le côté';
        if (b.top < main.top || b.bottom > main.bottom) return "hors de l'écran";
        return 'ok';
      }, target),
    )
    .toBe('ok');
}

const LOAD = '[data-testid="field-load-0"] > div';
const REPS = '[data-testid="field-reps-0"] > div';
const next = (page: Page) => page.getByTestId('guide-next').click();
const back = (page: Page) => page.getByTestId('guide-back').click();

test('première séance, retour à l’accueil, puis Progrès', async ({ page }) => {
  test.setTimeout(60_000); // le parcours le plus long : quatre écrans, et les bulles attendent
  await runOnboardingMinimal(page, { guide: true });
  await expect(bubble(page)).toHaveCount(0);
  await startSession(page);

  // La séance : la bulle avance avec les gestes.
  const card = page.getByTestId('exo-card-0');
  await expectBubbleOn(page, 'Ouvre un exercice', '[data-testid="exo-card-0"]');
  await page.getByTestId('btn-name-0').click();
  // La bulle attend que le bandeau et la case aient fini de battre.
  await expect(bubble(page)).toHaveCount(0);
  await expectBubbleOn(page, 'Choisis ta charge', LOAD);
  await expect(bubble(page)).toContainText('2 / 5');
  // Flèche éteinte tant que le geste n'est pas fait ; en arrière, l'exercice se referme.
  await expect(page.getByTestId('guide-next')).toBeDisabled();
  await back(page);
  await expectBubbleOn(page, 'Ouvre un exercice', '[data-testid="exo-card-0"]');
  await expect(page.getByTestId('btn-name-0')).toHaveAttribute('aria-expanded', 'false');
  await next(page);
  await expect(page.getByTestId('btn-name-0')).toHaveAttribute('aria-expanded', 'true');
  await expectBubbleOn(page, 'Choisis ta charge', LOAD);

  await card.getByTestId('input-load-0').fill('20');
  await card.getByTestId('input-load-0').blur();
  await expectBubbleOn(page, 'note tes reps', REPS);
  await expect(bubble(page)).toContainText(/même si tu as dépassé\s13/);
  await card.getByTestId('input-reps-0').fill('12');
  await next(page); // la flèche va plus vite que l'attente
  await expectBubbleOn(page, 'encore pu faire', '[data-testid="field-reserve-0"]');
  // La flèche revient à la bulle d'avant, puis au geste en cours.
  await back(page);
  await expectBubbleOn(page, 'note tes reps', REPS);
  await next(page);
  await expectBubbleOn(page, 'encore pu faire', '[data-testid="field-reserve-0"]');
  await expect(page.getByTestId('guide-next')).toBeDisabled();
  await card.getByTestId('rpe-slider-0').fill('8');
  await card.getByTestId('toggle-done-0').click();
  await expectBubbleOn(
    page,
    'Kotsh a estimé la charge suivante',
    '[data-testid="field-values-1"]',
  );
  await expect(page.getByTestId('guide-skip')).toHaveCount(0);
  await next(page);
  await expect(bubble(page)).toHaveCount(0);

  // Fermée trop vite : le logo la rouvre, et tout se relit au bouton.
  await page.getByTestId('guide-recall').click();
  await expect(page.getByTestId('guide-recall')).toHaveCount(0);
  await expectBubbleOn(page, 'Ouvre un exercice', '[data-testid="btn-name-0"]');
  // Elle glisse : à mi-chemin, elle n'est ni au départ ni à l'arrivée.
  await page.waitForTimeout(400);
  const start = (await bubble(page).boundingBox())!;
  await next(page);
  await expect
    .poll(async () => (await bubble(page).boundingBox())!.y, { intervals: [20] })
    .not.toBe(start.y);
  const midway = (await bubble(page).boundingBox())!;
  await expectBubbleOn(page, 'Choisis ta charge', LOAD);
  await page.waitForTimeout(400);
  const end = (await bubble(page).boundingBox())!;
  expect(midway.y).toBeGreaterThan(start.y);
  expect(midway.y).toBeLessThan(end.y);
  await page.getByTestId('guide-skip').click();

  await page.getByTestId('btn-finish-session').click();
  await page.getByTestId('dialog-confirm').click();

  // Le bilan : les barres, puis le Plafond.
  await expectBubbleOn(page, 'Le volume travaillé', '[data-testid="summary-muscle-pectoraux"]');
  await expect(page.getByTestId('guide-recall')).toHaveCount(0);
  await next(page);
  await expectBubbleOn(page, "L'objectif du muscle", '[data-testid="summary-bar-pectoraux"]');
  await next(page);
  await expectBubbleOn(page, 'Les muscles synergistes', '[data-testid="summary-other-muscles"]');
  await next(page);
  await expectBubbleOn(page, 'Ton Plafond', '[data-testid^="plafond-"]');
  await back(page);
  await expectBubbleOn(page, 'Les muscles synergistes', '[data-testid="summary-other-muscles"]');
  await next(page);
  await next(page);
  await expect(bubble(page)).toHaveCount(0);
  await page.getByTestId('btn-back-programme').click();

  // L'accueil : les lignes de progrès, puis le jour de la séance dans le calendrier.
  await expectBubbleOn(page, 'Indicateurs de progrès', '[data-testid="programme-widgets"]');
  await next(page);
  await expectBubbleOn(page, 'Tes séances', '[data-testid="month-calendar"] [data-status="done"]');
  await next(page);
  await expect(bubble(page)).toHaveCount(0);

  // Progrès › Volume : la semaine a du contenu.
  await page.getByRole('link', { name: 'Progrès', exact: true }).click();
  await expectBubbleOn(page, 'Carte du volume', '[data-testid="volume-silhouette"]');
  await next(page);
  await expect(bubble(page)).toHaveCount(0);

  // Lues, elles ne reviennent pas ; l'aide les rappelle, écran par écran.
  await page.reload();
  await page.getByRole('link', { name: 'Accueil' }).click();
  await page.waitForTimeout(800);
  await expect(bubble(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Profil' }).click();
  await page.getByTestId('profil-open-aide').click();
  await page.getByTestId('replay-session').click();
  await expect(page.getByTestId('replay-session')).toContainText('Prévu à ta prochaine séance');
  await page.getByTestId('replay-volume').click();
  await expect(bubble(page)).toContainText('Carte du volume');
  await page.getByRole('link', { name: 'Accueil' }).click();
  await page.waitForTimeout(800);
  await expect(bubble(page)).toHaveCount(0);
});

test('après « 4+ », la dernière bulle parle d’une proposition', async ({ page }) => {
  await runOnboardingMinimal(page, { guide: true });
  await startSession(page);
  await page.getByTestId('btn-name-0').click();
  const card = page.getByTestId('exo-card-0');
  await card.getByTestId('input-load-0').fill('10');
  await card.getByTestId('input-reps-0').fill('12');
  await card.getByTestId('rpe-slider-0').locator('xpath=preceding-sibling::div[1]').click();
  await card.getByTestId('toggle-done-0').click();
  await expectBubbleOn(
    page,
    'Kotsh propose une charge plus lourde',
    '[data-testid="field-values-1"]',
  );
  await expect(bubble(page)).toContainText('5 / 5');
});

test('« Fermer l’aide » ferme toute l’étape ; le logo la reprend où elle en était', async ({ page }) => {
  await runOnboardingMinimal(page, { guide: true });
  await startSession(page);
  await page.getByTestId('guide-skip').click();
  await expect(bubble(page)).toHaveCount(0);
  await page.getByTestId('btn-name-0').click();
  await page.waitForTimeout(800);
  await expect(bubble(page)).toHaveCount(0);
  await page.getByTestId('guide-recall').click();
  await expect(bubble(page)).toContainText('Choisis ta charge');
});
