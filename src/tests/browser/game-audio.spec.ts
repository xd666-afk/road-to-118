import { expect, test } from '@playwright/test';
import { createState } from '../../game/engine';
import { serialize } from '../../game/save';

test('collision and tab changes play separate cues over the quiet loop', async ({ page }) => {
  const state = createState(720);
  state.settings.guideDismissed = true;
  await page.addInitScript(save => {
    sessionStorage.setItem('road-to-118.intro-seen', '1');
    const key = 'road-to-118.save.v1';
    if (!localStorage.getItem(key)) localStorage.setItem(key, save);
    const startMusic = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args) {
      if (this.loop && this.buffer) document.documentElement.dataset.music = Math.round(this.buffer.duration).toString();
      return startMusic.apply(this, args);
    };
    const startTone = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args) {
      const root = document.documentElement;
      root.dataset.tones = [root.dataset.tones, this.type].filter(Boolean).join(',');
      return startTone.apply(this, args);
    };
  }, serialize(state));
  await page.goto('/');
  const root = page.locator('html');
  await expect(root).not.toHaveAttribute('data-music');
  await page.getByRole('button', { name: '手动碰撞' }).click();
  await expect(root).toHaveAttribute('data-tones', 'triangle,sine');
  await expect(root).toHaveAttribute('data-music', '53');
  const research = page.getByRole('navigation', { name: '主导航' }).getByRole('button', { name: '科研', exact: true });
  await research.click();
  await expect(root).toHaveAttribute('data-tones', 'triangle,sine,sine,sine');
  await research.click();
  await expect(root).toHaveAttribute('data-tones', 'triangle,sine,sine,sine');

  await page.getByRole('button', { name: '存档与设置' }).click();
  const music = page.getByRole('checkbox', { name: '背景音乐' });
  const effects = page.getByRole('checkbox', { name: '游戏音效' });
  await music.uncheck();
  await page.reload();
  await page.getByRole('button', { name: '存档与设置' }).click();
  await expect(music).not.toBeChecked();
  await expect(effects).toBeChecked();
});
