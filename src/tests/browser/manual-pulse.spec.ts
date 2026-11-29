import { expect, test, type Page } from '@playwright/test';
import { createState } from '../../game/engine';
import { D } from '../../game/numbers';
import { serialize } from '../../game/save';

async function openLab(page: Page) {
  const now = Date.parse('2026-11-19T00:00:00Z');
  const state = createState(712, now);
  state.settings.guideDismissed = true;
  state.reactors[0].discoveryHazard = 100_000;
  await page.clock.install({ time: now });
  await page.clock.pauseAt(now + 1000);
  await page.addInitScript(save => {
    sessionStorage.setItem('road-to-118.intro-seen', '1');
    const key = 'road-to-118.save.v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, save);
  }, serialize(state, now + 1000));
  await page.goto('/');
}

test('mouse and keyboard pulses pay exactly once, show feedback and survive reload', async ({ page }) => {
  await openLab(page);
  const pulse = page.getByRole('button', { name: '手动碰撞' });
  const coins = page.getByTestId('coins');
  await pulse.scrollIntoViewIfNeeded();
  expect(await pulse.boundingBox()).toEqual(await page.locator('.device').boundingBox());
  await expect(page.locator('.mp-reticle')).toHaveCount(0);
  await pulse.click({ position: { x: 13, y: 17 } });
  const effects = page.locator('.mp-fx-group');
  const readout = page.getByRole('group', { name: '碰撞读数' });
  await expect(coins).toHaveText('2');
  await expect(effects).toHaveCount(1);
  await expect(readout).toContainText('+2 碰撞能');
  await expect(readout).toContainText('+2 数据');
  const point = await effects.last().evaluate(el => [parseFloat(el.style.left), parseFloat(el.style.top)]);
  expect(Math.abs(point[0] - 13)).toBeLessThan(1);
  expect(Math.abs(point[1] - 17)).toBeLessThan(1);
  await expect(effects.last().locator('.mp-ring').first()).toBeAttached();
  await expect(effects.last().locator('.mp-sparks i')).toHaveCount(8);
  await pulse.press('Space');
  await expect(coins).toHaveText('4');
  await expect(page.locator('.mp-combo')).toHaveText('2 连击');
  const box = (await pulse.boundingBox())!;
  for (let i = 0; i < 15; i++) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(coins).toHaveText('34');
  await expect(effects).toHaveCount(12);
  await expect(readout).toHaveCount(1);
  await page.getByRole('button', { name: '运行中', exact: true }).click();
  await expect(pulse).toBeDisabled();
  await expect(coins).toHaveText('34');
  await page.reload();
  await expect(coins).toHaveText('34');
  await expect(pulse).toBeDisabled();
});

test('the industrial auto collision card reaches level ten and preserves its rate and switch', async ({ page }) => {
  const state = createState(713);
  state.settings.guideDismissed = true;
  state.coins = D('3e9');
  state.data = D('6e6');
  await page.addInitScript(save => {
    sessionStorage.setItem('road-to-118.intro-seen', '1');
    const key = 'road-to-118.save.v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, save);
  }, serialize(state));
  await page.clock.install();
  await page.clock.pauseAt(Date.now() + 1000);
  await page.goto('/');
  const lab = page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '实验室', exact: true });
  const research = page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '科研', exact: true });
  const card = page.getByRole('region', { name: '自动碰撞', exact: true });
  const auto = card.getByRole('button', { name: /模块已/ });
  const feedback = page.locator('.mp-fx-group');
  const readout = page.getByRole('group', { name: '碰撞读数' });
  await research.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await expect(card).toContainText('等级 1 / 10');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  await lab.click();
  await page.clock.runFor(1100);
  await expect(feedback).toHaveCount(1);
  await expect(readout).toContainText('+2 碰撞能');
  await expect(readout).toContainText('+2 数据');
  for (const [level, rate] of [[2, 2], [3, 4]]) {
    await research.click();
    await card.getByRole('button', { name: `升级至 ${level} 级` }).click();
    await expect(card.locator('.module-current')).toContainText(`每秒自动碰撞 ${rate} 次`);
    await lab.click();
    await page.clock.runFor(1050);
    await expect(feedback).toHaveCount(rate);
  }
  await research.click();
  for (let level = 4; level <= 10; level++) {
    await card.getByRole('button', { name: `升级至 ${level} 级` }).click();
  }
  await expect(card).toContainText('等级 10 / 10');
  await expect(card.locator('.module-current')).toContainText('每秒自动碰撞 120 次');
  await expect(card.getByRole('button', { name: /升级至/ })).toHaveCount(0);
  await lab.click();
  const stream = page.locator('.reactor-pulse-stream');
  await expect(stream).toBeVisible();
  await page.clock.runFor(1000);
  await expect(feedback.locator('xpath=self::*[@data-burst="30"]')).toHaveCount(4);
  await expect(feedback.last()).toHaveText('');
  await expect(readout).toContainText('×30 碰撞');
  await expect(readout).toContainText('+60 碰撞能');
  await page.getByRole('button', { name: '运行中', exact: true }).click();
  await page.clock.runFor(2100);
  await expect(feedback).toHaveCount(0);
  await expect(stream).toHaveCount(0);
  await expect(readout).toHaveCount(0);
  await expect(page.getByRole('button', { name: '手动碰撞' })).toBeDisabled();
  await page.reload();
  await research.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'true');
  await expect(card).toContainText('等级 10 / 10');
  await auto.click();
  await expect(auto).toHaveAttribute('aria-pressed', 'false');
  await lab.click();
  await page.getByRole('button', { name: '已暂停', exact: true }).click();
  await page.clock.runFor(2100);
  await expect(feedback).toHaveCount(0);
});

test.describe('mobile pulse', () => {
  test.use({ viewport: { width: 360, height: 800 }, hasTouch: true, reducedMotion: 'reduce' });

  test('a tap yields resources with reduced effects and without shifting the viewport', async ({ page }) => {
    await openLab(page);
    const pulse = page.getByRole('button', { name: '手动碰撞' });
    await pulse.scrollIntoViewIfNeeded();
    const before = await page.evaluate(() => window.scrollY);
    await pulse.tap({ position: { x: 12, y: 15 } });
    await expect(page.getByTestId('coins')).toHaveText('2');
    const feedback = page.locator('.manual-pulse[data-reduced-motion="true"] .mp-fx-group');
    await expect(feedback).toHaveCount(1);
    await expect(page.getByRole('group', { name: '碰撞读数' })).toContainText('+2 碰撞能');
    await expect(feedback.locator('.mp-sparks')).toHaveCSS('display', 'none');
    expect(await page.evaluate(() => window.scrollY)).toBe(before);
  });
});
