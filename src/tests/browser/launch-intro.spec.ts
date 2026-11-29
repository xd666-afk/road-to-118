import { expect, test } from '@playwright/test';

test('the collision credit hands off to the tutorial and plays once per tab', async ({ page }) => {
  await page.goto('/');
  const intro = page.getByRole('region', { name: '游戏开场' });
  await expect(intro).toBeVisible();
  await expect(intro.locator('.launch-intro__atom')).toHaveCount(2);
  await expect(intro.getByText('Developed by Qoder', { exact: true })).toHaveCSS('opacity', '1');
  await expect(intro.locator('img')).toHaveJSProperty('naturalWidth', 304);
  await expect(intro).toHaveCount(0);
  const welcome = page.getByRole('dialog', { name: '欢迎来到《通往118》' });
  await expect(welcome).toBeVisible();
  await page.reload();
  await expect(intro).toHaveCount(0);
  await expect(welcome).toBeVisible();
});

test('the mobile intro respects reduced motion and can be skipped', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 360, height: 640 });
  await page.goto('/');
  const intro = page.getByRole('region', { name: '游戏开场' });
  await expect(intro.getByText('Developed by Qoder', { exact: true })).toBeVisible();
  await expect(intro.locator('.launch-intro__collision')).toBeHidden();
  await intro.getByRole('button', { name: '跳过开场' }).click();
  await expect(intro).toHaveCount(0);
  await expect(page.getByRole('dialog', { name: '欢迎来到《通往118》' })).toBeVisible();
});

test('the two-lobed fusion grows a shared waist before becoming a round core', async ({ page }) => {
  await page.goto('/', { waitUntil: 'domcontentloaded' });
  const fused = await page.locator('.launch-intro__fusion').evaluate(element => new Promise<boolean>(resolve => {
    const canvas = element as HTMLCanvasElement;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return resolve(false);
    const middle = canvas.width / 2;
    const start = performance.now();
    let joined = false;
    const read = () => {
      const vertical = ctx.getImageData(middle, 0, 1, canvas.height).data;
      const horizontal = ctx.getImageData(0, middle, canvas.width, 1).data;
      const extent = (pixels: Uint8ClampedArray) => pixels.filter((value, i) => i % 4 === 3 && value > 160).length;
      const waist = extent(vertical);
      const width = extent(horizontal);
      if (width > 155 && waist > 5 && waist < 75) joined = true;
      if (joined && waist > 83 && width < 124) return resolve(true);
      if (performance.now() - start > 2500) return resolve(false);
      requestAnimationFrame(read);
    };
    requestAnimationFrame(read);
  }));
  expect(fused).toBe(true);
});
