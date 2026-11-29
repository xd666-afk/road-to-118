import { expect, test } from '@playwright/test';
import { Engine, createState } from '../../game/engine';
import { serialize } from '../../game/save';
import { enterLabPage, openLabPanel } from './lab-controls';

test('360px lab ticker lets clicks through, announces a variant, and honors its setting', async ({ page }) => {
  const engine = new Engine(createState(37));
  engine.target(1, 1);
  const state = engine.state;
  state.settings.guideDismissed = true;
  state.settings.reducedMotion = true;
  state.variantRng = 35;
  await page.addInitScript(save => {
    sessionStorage.setItem('road-to-118.intro-seen', '1');
    const key = 'road-to-118.save.v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, save);
  }, serialize(state));
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/');

  const ticker = page.getByRole('complementary', { name: '实验室短讯' });
  await expect(ticker).toBeVisible();
  await expect(ticker.locator('.lab-ticker__in')).toHaveCSS('animation-name', 'none');
  await expect(ticker).toHaveCSS('pointer-events', 'none');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  const tickerBox = (await ticker.boundingBox())!;
  const hud = (await page.locator('.scene-hud').boundingBox())!;
  const actions = (await page.locator('.scene-actions').boundingBox())!;
  expect(tickerBox.y).toBeGreaterThanOrEqual(hud.y + hud.height);
  expect(tickerBox.y + tickerBox.height).toBeLessThan(actions.y);
  const point = { x: tickerBox.x + tickerBox.width / 2, y: tickerBox.y + tickerBox.height / 2 };
  expect(await page.evaluate(({ x, y }) => !!document.elementFromPoint(x, y)?.closest('.manual-pulse__hit'), point)).toBe(true);
  await page.mouse.click(point.x, point.y);
  await expect(ticker).toContainText('观测到稀有变体 · ²H 氘');
  await expect(page.locator('.toast.variant')).toContainText('²H 氘');

  await openLabPanel(page, 'archive');
  await expect(ticker).toHaveCount(0);
  const hydrogen = page.getByRole('button', { name: /1号 氢 H .*有稀有变体/ });
  await expect(hydrogen).toHaveClass(/has-variant/);
  await expect(hydrogen.locator('.variant-mark')).toHaveText('✦');
  await hydrogen.click();
  await expect(page.getByRole('region', { name: '稀有变体' })).toContainText('+2% 样本产量 · 已生效');
  await page.keyboard.press('Escape');
  await enterLabPage(page, '统计');
  await expect(page.locator('.stat-card').filter({ hasText: '稀有变体' })).toContainText('1 / 14');
  await enterLabPage(page, '实验室');

  await page.getByRole('button', { name: '存档与设置' }).click();
  await page.getByRole('checkbox', { name: '实验室短讯' }).uncheck();
  await page.reload();
  await expect(ticker).toHaveCount(0);
  await page.getByRole('button', { name: '存档与设置' }).click();
  await expect(page.getByRole('checkbox', { name: '实验室短讯' })).not.toBeChecked();
});
