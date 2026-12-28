import { expect, test, type Page } from '@playwright/test';
import { runOnboardingMinimal } from './_helpers';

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

const REPS = '[data-testid="field-reps-0"] > div';
const next = (page: Page) => page.getByTestId('guide-next').click();
const back = (page: Page) => page.getByTestId('guide-back').click();

test('première séance, retour à l’accueil, puis Progrès', async ({ page }) => {
  await runOnboardingMinimal(page, { guide: true });
  await expect(bubble(page)).toHaveCount(0);
  await page.getByTestId('btn-first-session').click();
  await page.getByTestId('btn-new-session').click();

  // La séance : la bulle avance avec les gestes.
  const card = page.getByTestId('exo-card-0');
  await expectBubbleOn(page, 'Ouvre un exercice', '[data-testid="exo-card-0"]');
  await page.getByTestId('btn-name-0').click();
  await expectBubbleOn(page, 'note tes reps', REPS);
  await card.getByTestId('input-reps-0').fill('12');
  await card.getByTestId('input-reps-0').blur();
  await expectBubbleOn(page, 'encore pu faire', '[data-testid="field-reserve-0"]');
  // La flèche revient à la bulle d'avant, « Suivant » au geste en cours.
  await back(page);
  await expectBubbleOn(page, 'Vise 8–13 reps', REPS);
  await next(page);
  await expectBubbleOn(page, 'encore pu faire', '[data-testid="field-reserve-0"]');
  await card.getByTestId('rpe-slider-0').fill('8');
  await card.getByTestId('toggle-done-0').click();
  await expectBubbleOn(page, 'La charge vient de changer', '[data-testid="field-load-1"] > div');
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
  await expectBubbleOn(page, 'note tes reps', REPS);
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
  await expectBubbleOn(page, "L'objectif de la semaine", '[data-testid="summary-bar-pectoraux"]');
  await next(page);
  await expectBubbleOn(page, 'Les muscles synergistes', '[data-testid="summary-muscle-triceps"]');
  await next(page);
  await expectBubbleOn(page, 'Ton Plafond', '[data-testid^="plafond-"]');
  await back(page);
  await expectBubbleOn(page, 'Les muscles synergistes', '[data-testid="summary-muscle-triceps"]');
  await next(page);
  await next(page);
  await expect(bubble(page)).toHaveCount(0);
  await page.getByTestId('btn-back-programme').click();

  // L'accueil : prévoir la suite, sur la case du lendemain, puis les quatre tuiles.
  await expectBubbleOn(page, 'Prochaine séance', '[data-status="completed"] + *');
  await next(page);
  await expectBubbleOn(page, 'Indicateurs de progrès', '[data-testid="programme-widgets"]');
  await expect(page.getByTestId('widget-streak')).toContainText('en cours');
  await next(page);
  await expect(bubble(page)).toHaveCount(0);

  // Progrès › Volume : la semaine a du contenu.
  await page.getByRole('link', { name: 'Progrès' }).click();
  await expectBubbleOn(page, 'Carte du volume', '[data-testid="volume-silhouette"]');
  await next(page);
  await expectBubbleOn(page, 'Volume sur le cycle', '[data-testid^="volume-columns-"]');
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

test('« Passer » ferme toute l’étape ; le logo la reprend où elle en était', async ({ page }) => {
  await runOnboardingMinimal(page, { guide: true });
  await page.getByTestId('btn-first-session').click();
  await page.getByTestId('btn-new-session').click();
  await page.getByTestId('guide-skip').click();
  await expect(bubble(page)).toHaveCount(0);
  await page.getByTestId('btn-name-0').click();
  await page.waitForTimeout(800);
  await expect(bubble(page)).toHaveCount(0);
  await page.getByTestId('guide-recall').click();
  await expect(bubble(page)).toContainText('note tes reps');
});
