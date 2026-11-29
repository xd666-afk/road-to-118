import { D } from './numbers';
import { createState, FIRST_HELIUM_SECONDS } from './engine';
import { ACHIEVEMENTS, ARCHIVE_UNITS, BARIUM_ELEMENT, CAESIUM_ELEMENT, CALCIUM_ELEMENT, MODULE_ORDER, MODULE_UPGRADES, PLAYABLE_ELEMENTS, REACTORS, SAVE_VERSION, XENON_ELEMENT, archiveUnits } from './config';
import type { GameState } from './types';
import { isPulseBoostKind, PULSE_BOOST_MS } from './pulseBoosts';
import { ECHO_HITS, isTechniqueElement, LITHIUM_CHARGE, type TechniqueElement } from './pulseTechniques';
import { discoveryPreparation } from './discovery';
import { restoreSampleContract } from './sampleContract';
import { restoreExperimentBoard } from './experiments';
import { restoreAccelerator } from './accelerator';
import { restoreProjectOperations, restoreProjectProgress } from './projects';
import { variantById, VARIANTS } from '../data/variants';
import { VARIANT_DROP_PAUSE, VARIANT_MAX_PITY } from './variants';
export function serialize(s: GameState, now = Date.now()): string {
  return JSON.stringify({ ...s, savedAt: now, notices: [] });
}
export function deserialize(text: string): GameState {
  if (text.length > 2_000_000) throw new Error('存档文件过大。');
  let raw: any; try { raw = JSON.parse(text); } catch { throw new Error('无法读取存档：JSON 格式损坏。'); }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('这不是有效的游戏存档。');
  // v0/v1: released ten elements and three instruments.
  // v2: released twenty elements and five instruments.
  // v4 raises the archive goal and adds per-reactor jobs; v5 adds industry levels.
  if (![0, 1, 2, 3, 4, 5, 6, 7, 8, SAVE_VERSION].includes(raw.saveVersion)) throw new Error('存档版本不兼容。请保留原文件。');
  const legacy = raw.saveVersion < 4;
  const released10 = raw.saveVersion < 2, released20 = raw.saveVersion === 2;
  const expectedElements = released10 ? 10 : released20 ? 20 :
    raw.saveVersion < 6 ? XENON_ELEMENT : raw.saveVersion === 6 ? CAESIUM_ELEMENT : PLAYABLE_ELEMENTS;
  const expectedReactors = released10 ? 3 : released20 ? 5 : REACTORS.length;
  if (!Array.isArray(raw.elements) || raw.elements.length !== expectedElements || !Array.isArray(raw.reactors) || raw.reactors.length !== expectedReactors) throw new Error('存档缺少元素或设备数据。');
  const s = createState(1, 0), defaults = createState(1, 0), num = (v: unknown, max = Number.MAX_SAFE_INTEGER): number => { if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || v > max) throw new Error('存档包含无效数值。'); return v; };
  const amount = (v: unknown) => { if (typeof v !== 'string' || v.length > 10000) throw new Error('存档中的大数格式错误。'); let d; try { d = D(v); } catch { throw new Error('存档中的大数格式错误。'); } if (!d.isFinite() || d.lt(0) || d.e > 1e9) throw new Error('存档数值超出支持范围。'); return d; };
  const bool = (v: unknown) => { if (typeof v !== 'boolean') throw new Error('存档状态字段损坏。'); return v; };
  const time = (v: unknown): number | null => v === null || v === undefined ? null : num(v);
  s.seed = num(raw.seed, 0xffffffff); s.rng = num(raw.rng, 0xffffffff); s.elapsed = num(raw.elapsed); s.savedAt = num(raw.savedAt);
  s.coins = amount(raw.coins); s.data = amount(raw.data);
  let locked = false;
  s.elements = raw.elements.map((e: any, i: number) => {
    const discovered = bool(e.discovered); if (!discovered) locked = true; else if (locked) throw new Error('存档的元素发现顺序不正确。');
    const archiveLimit = legacy ? 50 : raw.saveVersion < 9 ? ARCHIVE_UNITS : archiveUnits(i + 1);
    const deposited = num(e.deposited, archiveLimit); if (!Number.isInteger(deposited)) throw new Error('收录进度必须为整数。');
    const inventory = amount(e.inventory), totalProduced = amount(e.totalProduced);
    const archived = bool(e.archived);
    const validArchive = archived
      ? deposited === archiveLimit || deposited === 50 || (!legacy && deposited === ARCHIVE_UNITS)
      : deposited < archiveLimit;
    if (!inventory.isInteger() || !totalProduced.isInteger() || !validArchive || (!discovered && (deposited > 0 || !inventory.isZero()))) throw new Error('元素库存或收录状态损坏。');
    if (totalProduced.lt(inventory.plus(deposited))) throw new Error('库存与历史产量不一致。');
    return { discovered, inventory, deposited, archived, totalProduced, firstDiscoveredAt: time(e.firstDiscoveredAt), firstDiscoveredReactor: time(e.firstDiscoveredReactor) === null ? null : num(e.firstDiscoveredReactor, REACTORS.length) };
  });
  // Preserve every released discovery and partial archive, then add the new
  // undiscovered future rows. This is an expansion, never a reset.
  s.elements.push(...defaults.elements.slice(expectedElements));
  if (!s.elements[0].discovered) throw new Error('存档缺少初始氢元素。');
  const max = s.elements.filter(e => e.discovered).length;
  if (Array.isArray(raw.variants)) {
    const ids = new Set(raw.variants);
    s.variants = VARIANTS.filter(variant => variant.z <= max && ids.has(variant.id)).map(variant => variant.id);
  }
  if (Number.isSafeInteger(raw.variantPity) && raw.variantPity >= 0) s.variantPity = Math.min(raw.variantPity, VARIANT_MAX_PITY);
  if (Number.isInteger(raw.variantRng) && raw.variantRng >= 0 && raw.variantRng <= 0xffffffff) s.variantRng = raw.variantRng;
  if (typeof raw.variantNextRollAt === 'number' && raw.variantNextRollAt >= s.elapsed && raw.variantNextRollAt <= s.elapsed + VARIANT_DROP_PAUSE) {
    s.variantNextRollAt = raw.variantNextRollAt;
  }
  const preparation = discoveryPreparation(max + 1);
  s.discoveryWait = raw.discoveryWait === undefined ? preparation : num(raw.discoveryWait, preparation);
  s.reactors = raw.reactors.map((r: any, i: number) => {
    if (r.id !== i + 1 || !r.upgrades) throw new Error('设备数据损坏。');
    const upgrades = {} as GameState['reactors'][0]['upgrades'];
    for (const key of ['atoms', 'speed', 'yield', 'capacity'] as const) { const n = num(r.upgrades[key], 1e7); if (!Number.isInteger(n)) throw new Error('升级等级必须为整数。'); upgrades[key] = n; }
    const target = num(r.target, Math.min(XENON_ELEMENT, max + 1)); if (target < 1 || !Number.isInteger(target)) throw new Error('设备目标无效。');
    const job = !legacy && (r.job === 'explore' || r.job === 'archive' || (r.job === 'produce' && target <= max)) ? r.job : 'manual';
    return { id: i + 1, built: bool(r.built), active: bool(r.active), target, exploring: bool(r.exploring), job, upgrades, events: amount(r.events), discoveryHazard: num(r.discoveryHazard), productionRemainder: amount(r.productionRemainder), eventRemainder: r.eventRemainder === undefined ? D(0) : amount(r.eventRemainder) };
  });
  if (released10) s.reactors.push(...defaults.reactors.slice(3).map(r => ({ ...r, discoveryHazard: 1 })));
  else if (released20) s.reactors.push(...defaults.reactors.slice(5).map(r => ({ ...r, discoveryHazard: 1 })));
  if (!s.reactors[0].built || s.reactors.some(r => r.built && !s.elements[REACTORS[r.id - 1].unlock - 1].discovered)) throw new Error('设备开放状态不正确。');
  if (!raw.modules || !raw.automation || !raw.stats) throw new Error('存档缺少工业或统计数据。');
  for (const key of MODULE_ORDER) {
    s.modules[key] = key === 'autoPulse' || bool(raw.modules[key]);
    s.automation[key] = key === 'autoPulse' && raw.automation[key] === undefined ? false : bool(raw.automation[key]);
    if (s.automation[key] && !s.modules[key]) throw new Error('工业模块尚未研发。');
    if (raw.saveVersion >= 5) {
      const savedLevel = raw.moduleLevels?.[key];
      const level = num(key === 'autoPulse' && savedLevel === undefined ? 1 : savedLevel, MODULE_UPGRADES[key].length + 1);
      if (!Number.isInteger(level) || level < 1 || (level > 1 && !s.modules[key])) throw new Error('工业模块等级无效。');
      s.moduleLevels[key] = level;
    }
  }
  if ((s.modules.reaction && !s.modules.feed) || (s.modules.allocation && !s.modules.reaction)) throw new Error('工业模块顺序损坏。');
  if (!['explore', 'produce', 'archive', 'custom'].includes(raw.automation.mode)) throw new Error('工作模式损坏。');
  s.automation.mode = raw.automation.mode; s.automation.reserve = amount(raw.automation.reserve); s.automation.target = num(raw.automation.target, Math.min(max, XENON_ELEMENT));
  if (!Number.isInteger(s.automation.target) || s.automation.target < 1) throw new Error('生产目标无效。');
  if (legacy) {
    if (s.automation.mode === 'archive' && s.modules.reaction) {
      for (const r of s.reactors) if (r.built && !r.exploring) r.job = 'archive';
    } else s.automation.mode = 'custom';
  } else {
    s.automation.feedScope = raw.automation.feedScope === 'all' ? 'all' : 'latest';
    s.automation.allocationScope = raw.automation.allocationScope === 'calibration' ? 'calibration' : 'all';
  }
  for (const k of ['events', 'produced', 'earned', 'peak'] as const) s.stats[k] = amount(raw.stats[k]);
  s.stats.builds = num(raw.stats.builds, REACTORS.length); s.stats.purchases = num(raw.stats.purchases); s.stats.lastEvent = typeof raw.stats.lastEvent === 'string' ? raw.stats.lastEvent.slice(0, 200) : '存档已恢复';
  const oldStage = time(raw.stats.completedAt);
  // Released v2's completedAt meant "50 Ca archived". It is preserved as the
  // calcium checkpoint and must never be reinterpreted as the Xenon endpoint.
  s.stats.neonCompletedAt = released10 ? oldStage : time(raw.stats.neonCompletedAt);
  s.stats.calciumCompletedAt = released10 ? null : released20 ? oldStage : time(raw.stats.calciumCompletedAt);
  s.stats.xeCompletedAt = released10 || released20 ? null : time(raw.stats.xeCompletedAt);
  s.stats.completedAt = released10 || released20 ? null : oldStage;
  if ((s.stats.neonCompletedAt !== null) !== s.elements[9].archived) throw new Error('氖的完成状态与收录进度不一致。');
  if ((s.stats.calciumCompletedAt !== null) !== s.elements[CALCIUM_ELEMENT - 1].archived) throw new Error('钙的完成状态与收录进度不一致。');
  if ((s.stats.xeCompletedAt !== null) !== s.elements[XENON_ELEMENT - 1].archived) throw new Error('氙的完成状态与收录进度不一致。');
  if ((s.stats.completedAt !== null) !== s.elements.slice(0, XENON_ELEMENT).every(e => e.archived)) throw new Error('完整收集状态与档案不一致。');
  const validMilestones = new Set(['complete', 'neonArchive', 'xeArchive', 'stage54', 'firstUpgrade', 'firstArchive', 'pulsePickup', 'boostedPulse', 'acceleratorIntro', 'module_feed', 'module_reaction', 'module_allocation', ...Array.from({ length: PLAYABLE_ELEMENTS - 1 }, (_, i) => `element${i + 2}`), ...REACTORS.slice(1).map(r => `reactor${r.id}`)]);
  s.stats.milestones = {}; for (const [k, v] of Object.entries(raw.stats.milestones || {})) { const key = released10 && k === 'complete' ? 'neonArchive' : k; if (validMilestones.has(key)) s.stats.milestones[key] = num(v); }
  if (released10 && oldStage !== null && s.stats.milestones.neonArchive === undefined) s.stats.milestones.neonArchive = oldStage;
  const valid = new Set<string>(ACHIEVEMENTS.map(a => a.id)); if (!Array.isArray(raw.achievements)) throw new Error('成就数据损坏。');
  s.achievements = [...new Set<string>(raw.achievements.filter((id: unknown) => typeof id === 'string' && valid.has(id)))];
  if (raw.settings && typeof raw.settings === 'object') {
    s.settings.scientific = raw.settings.scientific === true; s.settings.reducedMotion = raw.settings.reducedMotion === true; s.settings.guideDismissed = raw.settings.guideDismissed === true;
    s.settings.collisionSound = raw.settings.collisionSound === true;
    s.settings.backgroundMusic = raw.settings.backgroundMusic !== false;
    s.settings.labTicker = raw.settings.labTicker !== false;
    s.settings.handsOnGuide = raw.settings.handsOnGuide === true || (raw.settings.handsOnGuide === undefined && !!raw.firstRun);
    s.settings.mix = Array.isArray(raw.settings.mix) ? [...new Set<number>(raw.settings.mix.filter((z: unknown) => typeof z === 'number' && Number.isInteger(z) && z >= 1 && z <= max))].slice(0, PLAYABLE_ELEMENTS) : [1];
    if (!s.settings.mix.length) s.settings.mix = [1];
  }
  s.noticeSeq = raw.noticeSeq === undefined ? 0 : num(raw.noticeSeq);
  const tech = raw.pulseTech;
  if (Number.isInteger(tech?.echoHits) && tech.echoHits >= 0 && tech.echoHits < ECHO_HITS && s.elements[1].archived) {
    s.pulseTech.echoHits = tech.echoHits;
  }
  if (Number.isInteger(tech?.lithium) && tech.lithium >= 0 && tech.lithium <= LITHIUM_CHARGE && s.elements[2].archived) {
    s.pulseTech.lithium = tech.lithium;
  }
  if (Array.isArray(tech?.tried)) {
    s.pulseTech.tried = [...new Set<TechniqueElement>(tech.tried.filter((z: unknown) => isTechniqueElement(z) && z <= max))];
  }
  const boost = raw.pulseBoost;
  if (isPulseBoostKind(boost?.kind) && typeof boost.expiresAt === 'number' && Number.isFinite(boost.expiresAt) &&
    boost.expiresAt > s.savedAt && boost.expiresAt <= s.savedAt + PULSE_BOOST_MS) {
    s.pulseBoost = { kind: boost.kind, expiresAt: boost.expiresAt };
  }
  if (max === 1 && raw.firstRun) {
    const { step, remaining } = raw.firstRun;
    if (step === 'welcome' || step === 'start' || step === 'charge' || step === 'sample' || step === 'explore' || step === 'free') s.firstRun = { step };
    if (step === 'helium' && typeof remaining === 'number' && remaining > 0 && remaining <= FIRST_HELIUM_SECONDS) {
      s.firstRun = { step, remaining };
    }
  }
  if (max >= 10 && max < XENON_ELEMENT && raw.observation?.z === max + 1) {
    const progress = raw.observation.progress;
    if (typeof progress === 'number' && progress >= 0 && progress < 1) s.observation = { z: max + 1, progress };
  }
  s.sampleContract = restoreSampleContract(raw.sampleContract, s);
  s.experimentBoard = restoreExperimentBoard(raw.experimentBoard, s);
  s.accelerator = restoreAccelerator(s, raw.accelerator);
  s.projects = restoreProjectProgress(s, raw.projects);
  s.projectOperations = restoreProjectOperations(s, raw.projectOperations);
  if (s.elements[CAESIUM_ELEMENT - 1].discovered && !s.accelerator.commissioned) throw new Error('铯档案缺少加速环的试束记录。');
  if (s.elements[BARIUM_ELEMENT - 1].discovered && !s.elements[CAESIUM_ELEMENT - 1].archived) throw new Error('钡档案缺少铯的收录记录。');
  s.saveVersion = SAVE_VERSION; s.notices = []; return s;
}
