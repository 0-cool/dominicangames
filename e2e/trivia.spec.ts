import { expect, test, type Page } from '@playwright/test';

/**
 * ¿Qué tan dominicano eres?: a guest plays a real run (the browser never knows the answer, so it keeps answering the
 * first option until it misses), sees the explanation and source, gets a classification and joins the ranking with
 * a nickname. Also: resume after reload, keyboard play, mobile layout and recovery when the network drops.
 */
const PLAY = '/juegos/que-tan-dominicano/jugar';

async function startRun(page: Page) {
  await page.goto(PLAY);
  await expect(page.getByText('Una respuesta incorrecta y termina tu partida.')).toBeVisible();
  await page.getByTestId('trivia-play').click();
  await expect(page.getByTestId('trivia-screen')).toHaveAttribute('data-phase', 'question');
}

/** Answers with the first option until the run ends; returns the number of correct answers. */
async function playUntilOver(page: Page): Promise<number> {
  let correct = 0;
  for (let i = 0; i < 200; i++) {
    await expect(page.getByTestId('trivia-screen')).toHaveAttribute('data-phase', 'question');
    await page.getByTestId('trivia-option-0').click();
    const fb = page.getByTestId('trivia-feedback');
    await expect(fb).toBeVisible();
    await expect(fb.getByRole('link')).toHaveAttribute('href', /^https:\/\//);
    const ok = (await fb.getAttribute('data-correct')) === 'true';
    if (ok) correct++;
    await page.getByTestId('trivia-next').click();
    if (!ok) break;
    // the HUD follows the server
    await expect(page.getByTestId('trivia-correct')).toHaveText(String(correct));
  }
  await expect(page.getByTestId('trivia-result')).toBeVisible();
  return correct;
}

test.describe('¿Qué tan dominicano eres?', () => {
  test('game page: guest play, categories, ranking and FAQ', async ({ page }) => {
    await page.goto('/juegos/que-tan-dominicano');
    await expect(page.getByTestId('game-detail')).toHaveAttribute('data-game', 'que-tan-dominicano');
    await expect(page.getByTestId('game-play')).toHaveAttribute('href', PLAY);
    for (const c of ['gastronomia', 'expresiones', 'musica', 'deportes', 'geografia', 'tradiciones', 'vida_cotidiana', 'historia', 'farandula']) await expect(page.getByTestId(`trivia-cat-${c}`)).toBeVisible();
    await expect(page.getByTestId('trivia-records')).toBeVisible();
    await page.goto('/juegos');
    await expect(page.getByTestId('play-que-tan-dominicano')).toHaveAttribute('href', PLAY);
  });

  test('a guest plays until the first mistake and joins the ranking with a nickname', async ({ page }) => {
    const nick = `Tiguere${Date.now() % 100000}`;
    await startRun(page);
    await expect(page.getByTestId('trivia-question')).not.toBeEmpty();
    await expect(page.getByTestId('trivia-category')).toBeVisible();
    await expect(page.getByTestId('trivia-difficulty')).toHaveText(/Fácil|Intermedio|Experto/);
    const correct = await playUntilOver(page);
    await expect(page.getByTestId('trivia-classification')).toHaveText(/Turista perdido|Dominicano en práctica|Dominicano de corazón|Dominicano auténtico|Dominicano de pura cepa|Leyenda dominicana|Patrimonio nacional/);
    if (correct === 0) {
      // nothing to save: runs without points never enter the ranking
      await expect(page.getByTestId('trivia-name-form')).toHaveCount(0);
    } else {
      await page.locator('#trivia-nick').fill(nick);
      await page.getByRole('button', { name: 'Guardar en el ranking' }).click();
      await expect(page.getByTestId('trivia-name-form')).toHaveCount(0);
      await expect(page.getByTestId('trivia-ranks')).toContainText('Hoy #');
      await page.getByTestId('trivia-see-ranking').click();
      await page.getByRole('tab', { name: 'Hoy' }).click();
      await expect(page.getByTestId('trivia-ranking')).toContainText(nick);
      await page.keyboard.press('Escape');
    }
    await expect(page.getByTestId('trivia-play-again')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Volver a DominicanGames' })).toHaveAttribute('href', '/');
  });

  test('a reload resumes the same question; the keyboard answers', async ({ page }) => {
    await startRun(page);
    const text = await page.getByTestId('trivia-question').innerText();
    const options = await Promise.all([0, 1, 2, 3].map((i) => page.getByTestId(`trivia-option-${i}`).innerText()));
    await page.reload();
    await expect(page.getByTestId('trivia-screen')).toHaveAttribute('data-phase', 'question');
    await expect(page.getByTestId('trivia-question')).toHaveText(text);
    expect(await Promise.all([0, 1, 2, 3].map((i) => page.getByTestId(`trivia-option-${i}`).innerText()))).toEqual(options);
    await page.keyboard.press('2');
    await expect(page.getByTestId('trivia-feedback')).toBeVisible();
    await expect(page.getByTestId('trivia-next')).toBeFocused();
  });

  test('a lost connection keeps the answer and lets the player retry', async ({ page }) => {
    await startRun(page);
    await page.route('**/api/arcade/que-tan-dominicano/runs/*/answer', (r) => r.abort('internetdisconnected'));
    await page.getByTestId('trivia-option-1').click();
    await expect(page.getByRole('alert')).toContainText('Sin conexión');
    await expect(page.getByTestId('trivia-feedback')).toHaveCount(0);
    await page.unroute('**/api/arcade/que-tan-dominicano/runs/*/answer');
    await page.getByRole('button', { name: 'Reintentar' }).click();
    await expect(page.getByTestId('trivia-feedback')).toBeVisible();
  });

  test('fits a phone screen', async ({ browser }) => {
    const ctx = await browser.newContext({ viewport: { width: 375, height: 740 }, isMobile: true, hasTouch: true });
    const page = await ctx.newPage();
    await startRun(page);
    for (let i = 0; i < 4; i++) await expect(page.getByTestId(`trivia-option-${i}`)).toBeVisible();
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(0);
    await page.getByTestId('trivia-option-0').tap();
    await expect(page.getByTestId('trivia-feedback')).toBeVisible();
    await ctx.close();
  });
});
