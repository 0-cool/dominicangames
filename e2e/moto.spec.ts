import { expect, test, type Page } from '@playwright/test';

/**
 * Moto RD: guests and accounts drive real routes. The run is driven in real time by the test autopilot through the
 * debug hook (development / E2E builds only) instead of the keyboard; the server replays the recorded inputs.
 */
async function driveToEnd(page: Page) {
  await expect(page.getByTestId('moto-screen')).toHaveAttribute('data-state', /ready|playing/);
  await page.evaluate(() => {
    const w = window as unknown as { __MOTO__: { driver: unknown }; __MOTO_AUTOPILOT__: unknown };
    w.__MOTO__.driver = w.__MOTO_AUTOPILOT__;
  });
  await expect(page.getByTestId('moto-results')).toBeVisible({ timeout: 90_000 });
  await page.evaluate(() => ((window as unknown as { __MOTO__: { driver: unknown } }).__MOTO__.driver = null));
}

test.describe('Moto RD', () => {
  test('game page: routes, garage, rankings and FAQ', async ({ page }) => {
    await page.goto('/juegos/moto-rd');
    await expect(page.getByTestId('game-detail')).toHaveAttribute('data-game', 'moto-rd');
    await expect(page.getByTestId('game-play')).toHaveAttribute('href', '/juegos/moto-rd/jugar');
    for (const id of ['malecon', 'jarabacoa', 'samana', 'bani', 'constanza', 'santiago', 'barahona', 'pico']) await expect(page.getByTestId(`moto-route-${id}`)).toBeVisible();
    await expect(page.getByTestId('moto-records')).toBeVisible();
    await expect(page.getByText('no se compran con dinero real')).toBeVisible();
    await page.goto('/juegos');
    await expect(page.getByTestId('play-moto-rd')).toHaveAttribute('href', '/juegos/moto-rd/jugar');
  });

  test('a guest finishes El Malecón, earns stars and puts a nickname in the ranking', async ({ page }) => {
    test.setTimeout(240_000);
    const nick = `Pasolero ${Date.now() % 100000}`;
    await page.goto('/juegos/moto-rd/jugar');
    await expect(page.getByTestId('moto-menu')).toBeVisible({ timeout: 60_000 });
    await expect(page.getByTestId('moto-level-jarabacoa')).toHaveAttribute('data-locked', '1');
    // the garage is for accounts
    await page.getByTestId('moto-garage-open').click();
    await expect(page.getByTestId('moto-garage')).toContainText('Crear cuenta');
    await page.getByTestId('moto-garage-back').click();

    await page.getByTestId('moto-play').click();
    await expect(page.getByTestId('moto-screen')).toHaveAttribute('data-view', 'game');
    // pause / resume from the keyboard
    await expect(page.getByTestId('moto-screen')).toHaveAttribute('data-state', 'playing');
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('moto-paused')).toBeVisible();
    await page.keyboard.press('Escape');
    await driveToEnd(page);
    await expect(page.getByTestId('moto-results')).toHaveAttribute('data-finished', '1');
    await expect(page.getByTestId('moto-time')).toBeVisible();
    await page.screenshot({ path: 'test-results/ui-moto-results.png' });
    await page.getByTestId('moto-nick').fill(nick);
    await page.getByTestId('moto-save').click();
    await expect(page.getByTestId('moto-submit-status').first()).toContainText(/Puesto/i, { timeout: 30_000 });
    await expect(page.getByTestId('moto-board')).toContainText(nick);
    // back to the routes: stars kept in this browser open route 2
    await page.getByTestId('moto-menu-btn').click();
    await expect(page.getByTestId('moto-menu')).toBeVisible();
    await expect(page.getByTestId('moto-level-jarabacoa')).toHaveAttribute('data-locked', '0');
  });

  test('an account earns coins and spends them in the garage', async ({ page }) => {
    test.setTimeout(240_000);
    const id = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
    const password = 'clave-de-prueba-segura-2026';
    await page.goto('/registro?next=/juegos/moto-rd/jugar');
    await page.getByLabel('Correo electrónico').fill(`moto_${id}@example.com`);
    await page.getByLabel('Nombre de usuario').fill(`moto_${id}`.slice(0, 24));
    await page.getByLabel('Contraseña', { exact: true }).fill(password);
    await page.getByLabel('Confirmar contraseña').fill(password);
    await page.locator('input[name="acceptTerms"]').check();
    await page.getByRole('button', { name: 'Crear cuenta gratis' }).click();
    await expect(page).toHaveURL(/\/juegos\/moto-rd\/jugar$/);
    await expect(page.getByTestId('moto-coins')).toHaveText('0', { timeout: 30_000 });

    await page.getByTestId('moto-play').click();
    await driveToEnd(page);
    await expect(page.getByTestId('moto-submit-status').first()).toContainText(/monedas/i, { timeout: 30_000 });
    // a second run of the same route also pays (coins collected + tricks + stars)
    await page.getByTestId('moto-again').click();
    await driveToEnd(page);
    await expect(page.getByTestId('moto-submit-status').first()).toContainText(/monedas/i, { timeout: 30_000 });
    await page.getByTestId('moto-menu-btn').click();
    const coins = Number((await page.getByTestId('moto-coins').innerText()).replace(/\D/g, ''));
    expect(coins).toBeGreaterThanOrEqual(80);
    await page.getByTestId('moto-garage-open').click();
    await expect(page.getByTestId('moto-garage-coins')).toHaveText(String(coins));
    await page.getByTestId('moto-part-motor').getByRole('button').click();
    await expect(page.getByTestId('moto-garage-coins')).toHaveText(String(coins - 80));
    await expect(page.getByTestId('moto-part-motor').getByLabel('Nivel 1 de 5')).toBeVisible();
    await page.getByTestId('moto-paint-azul').click();
    await expect(page.getByTestId('moto-paint-azul')).toContainText('En uso');
    await page.screenshot({ path: 'test-results/ui-moto-garage.png' });
  });

  test('desktop only: a small window asks for a bigger one', async ({ page }) => {
    await page.setViewportSize({ width: 1000, height: 640 });
    await page.goto('/juegos/moto-rd/jugar');
    await expect(page.getByTestId('moto-too-small')).toBeVisible();
    await expect(page.getByTestId('moto-too-small')).toContainText('1280 × 720');
  });
});
