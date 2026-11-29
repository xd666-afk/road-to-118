import { ARCHIVE_UNITS } from './config';
import { archivedCount, discoveredMax } from './engine';
import type { GameState } from './types';

const lessons = [
  { id: 'pickup', title: '拾取灵感点', detail: '点击「放出练习灵感点」，再点屏幕上落下的灵感点。拾取后，手动碰撞获得的碰撞能和研究数据翻倍，持续 1 分钟。' },
  { id: 'pulse', title: '用灵感触发碰撞', detail: '去点反应容器图片中的任意位置，看看这次碰撞实际拿到了多少资源。灵感结束后可以再放出一个练习灵感点。' },
  { id: 'feed', title: '研发原料补充', detail: '研发原料补充模块，让仪器自动补样。' },
  { id: 'be', title: '发现铍，开放第二代仪器', detail: '用 I 级容器探索锂和铍。' },
  { id: 'build', title: '建造 II 级反应容器', detail: '在科研中建造受控反应容器。' },
  { id: 'reaction', title: '研发自动反应', detail: '研发自动反应模块，开启批量生产。' },
  { id: 'upgrade', title: '把自动反应升到 2 级', detail: '点击「升级至 2 级」，提高批量生产倍率。' },
  { id: 'archive', title: '收录第一种元素', detail: `让 I 级容器生产氢。累计提交 ${ARCHIVE_UNITS} 份即可在周期表点亮档案并激活能力。` },
] as const;

export const LAB_GUIDE_LENGTH = lessons.length;

export function labGuideStep(state: GameState) {
  const done = [
    state.stats.milestones.pulsePickup !== undefined,
    state.stats.milestones.boostedPulse !== undefined,
    state.modules.feed,
    discoveredMax(state) >= 4,
    state.reactors[1].built,
    state.modules.reaction,
    state.moduleLevels.reaction >= 2,
    archivedCount(state) > 0,
  ];
  const step = done.indexOf(false);
  return step < 0
    ? { id: 'done' as const, step: LAB_GUIDE_LENGTH, title: '你已完成新手实验', detail: '继续在实验室探索。首次发现氖（Ne）后，科研园区和加速大厅会开放。' }
    : { ...lessons[step], step };
}

export type LabGuideStep = ReturnType<typeof labGuideStep>;
