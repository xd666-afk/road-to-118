import { D, Big, finiteNumber } from './numbers';
import type { Amount } from './numbers';
import { laboratoryBonuses, lithiumSampleYield, spectrumReportReward } from './abilityProgress';
import { discoveryPreparation, discoveryStage, hasCalibration, isCalibrationSpecimen, observationProgress, observationRate, stageReadiness } from './discovery';
import { ACHIEVEMENTS, ARCHIVE_UNITS, BARIUM_ELEMENT, CAESIUM_ELEMENT, CALCIUM_ELEMENT, MODULES, OFFLINE_LIMIT, PLAYABLE_ELEMENTS, REACTORS, SAVE_VERSION, XENON_ELEMENT, archiveUnits, feedDiscount, filingDataPerSample, modulePrerequisite, productionParallel } from './config';
import { coinPerEvent, eventRate, firstDiscoveryRate, maxAffordable, price, probability, usefulAtomPurchase } from './economy';
import { poisson, random, waitingHazard } from './rng';
import type { GameState, Module, Notice, ReactorJob, ReactorState, Upgrade, WorkMode } from './types';
import { element } from '../data/elements';
import { acceleratorBatch, acceleratorReadiness, acceleratorSegments, acceleratorSweep, activeAcceleratorTarget, bariumBeamOffset, segmentReadiness, type AcceleratorTarget } from './accelerator';
import { PULSE_BOOST_MS, PULSE_BOOSTS, PULSE_DROP_MS, PULSE_DROP_RETRACT_MS, type PulseBoostKind, type PulseDrop } from './pulseBoosts';
import { canTryTechnique, ECHO_EXTRA_DATA_MULTIPLIER, ECHO_HITS, LITHIUM_CHARGE, LITHIUM_SAMPLES, TRIAL_ECHO_DATA, TRIAL_LITHIUM_SAMPLES, type TechniqueElement } from './pulseTechniques';
import { advanceSampleContract, assignedToSample, isSampleAnswer, isSampleRoute, sampleAnswer, sampleReady, SAMPLE_GUESS_BONUS, SAMPLE_ROUTES, type SampleAnswer, type SampleRoute } from './sampleContract';
import { availableIndustryUpgrade, EXPERIMENT_SECONDS, experimentProduction, industryUpgradePrice, isOfferAvailable, nextExperimentRound, NEXT_EXPERIMENT_SECONDS, productionPlans, type ExperimentBoard, type ExperimentOffer } from './experiments';
import { knownReactorSample, NEON_CALIBRATION_REWARD, NEON_REFERENCE_LINES, projectBonus, projects, pulseStationLimits, researchCampusUnlocked, researchContribution, separationBonus, separationCost, SPECTRAL_SAMPLES, SPECTRAL_SECONDS, spectrumReward, STATION_SURGE, type ProjectId } from './projects';
import { canRollVariant, hasUnobservedVariant, rollVariant } from './variants';

export function createState(seed = Date.now() >>> 0, now = Date.now()): GameState {
  const s: GameState = {
    saveVersion: SAVE_VERSION, savedAt: now, elapsed: 0, seed, rng: seed >>> 0, coins: D(0), data: D(0),
    reactors: REACTORS.map(({ id }) => ({ id, built: id === 1, active: true, target: 2, exploring: false, job: 'manual', upgrades: { atoms: 0, speed: 0, yield: 0, capacity: 0 }, events: D(0), discoveryHazard: 1, productionRemainder: D(0), eventRemainder: D(0) })),
    elements: Array.from({ length: PLAYABLE_ELEMENTS }, (_, i) => ({ discovered: i === 0, inventory: D(0), deposited: 0, archived: false, firstDiscoveredAt: i === 0 ? 0 : null, firstDiscoveredReactor: i === 0 ? 1 : null, totalProduced: D(0) })),
    modules: { feed: false, reaction: false, allocation: false, autoPulse: true },
    moduleLevels: { feed: 1, reaction: 1, allocation: 1, autoPulse: 1 },
    automation: { feed: false, reaction: false, allocation: false, autoPulse: false, reserve: D(100), mode: 'custom', target: 1, feedScope: 'latest', allocationScope: 'all' },
    stats: { events: D(0), produced: D(0), earned: D(0), peak: D(0), builds: 1, purchases: 0, lastEvent: '实验室已准备就绪', neonCompletedAt: null, calciumCompletedAt: null, xeCompletedAt: null, completedAt: null, milestones: {} },
    achievements: [], settings: { scientific: false, reducedMotion: false, collisionSound: true, backgroundMusic: true, guideDismissed: false, handsOnGuide: false, mix: [1], labTicker: true },
    notices: [], noticeSeq: 0,
    variants: [], variantPity: 0,
    accelerator: { built: 0, commissioned: false },
    projects: { spectroscopy: { built: 0, funded: 0 }, separation: { built: 0, funded: 0 }, pulse: { built: 0, funded: 0 } },
    projectOperations: { pulseCharge: 0, pulseHits: 0 },
    discoveryWait: 0,
    pulseTech: { echoHits: 0, lithium: 0, tried: [] },
  };
  for (const r of s.reactors) r.discoveryHazard = waitingHazard(s);
  return s;
}
export const discoveredMax = (s: GameState) => s.elements.filter(e => e.discovered).length;
export const archivedCount = (s: GameState) => s.elements.filter(e => e.archived).length;
export const highestReactor = (s: GameState) => s.reactors.filter(r => r.built).at(-1)!;
export const FIRST_HELIUM_SECONDS = 5;

export function createFirstRun(seed?: number, now?: number): GameState {
  const s = createState(seed, now);
  s.firstRun = { step: 'welcome' };
  s.settings.handsOnGuide = true;
  s.reactors[0].active = false;
  s.reactors[0].target = 1;
  return s;
}

export class Engine {
  state: GameState;
  pulseDrop?: PulseDrop;
  private nextPulseDropAt?: number;
  private dropSequence = 0;
  // UI notifications are transient; achievement/progression flags live in state.
  constructor(state = createState()) { this.state = state; }
  notify(kind: Notice['kind'], text: string, z?: number) {
    const s = this.state; s.stats.lastEvent = text;
    s.notices.push({ id: ++s.noticeSeq, kind, text, z });
    if (s.notices.length > 80) s.notices.splice(0, s.notices.length - 80);
  }
  award(id: string) {
    const s = this.state;
    if (s.achievements.includes(id)) return;
    s.achievements.push(id); this.notify('achievement', `成就解锁 · ${ACHIEVEMENTS.find(a => a.id === id)?.name}`);
  }
  toggleReactor(id: number) {
    const r = this.state.reactors[id - 1];
    if (!r?.built) return;
    r.active = !r.active;
    if (id === 1 && r.active && this.state.firstRun?.step === 'start') this.state.firstRun = { step: 'charge' };
  }

  beginOpening() {
    if (this.state.firstRun?.step === 'welcome') this.state.firstRun = { step: 'start' };
  }

  skipOpening() {
    const s = this.state;
    if (!s.firstRun || s.firstRun.step === 'helium') return;
    if (s.firstRun.step === 'welcome' || s.firstRun.step === 'start') s.reactors[0].active = true;
    s.firstRun = { step: 'free' };
    s.settings.guideDismissed = true;
  }

  target(id: number, z: number, exploring = false): boolean {
    if (!this.setTarget(id, z, exploring)) return false;
    const reactor = this.state.reactors[id - 1];
    if (reactor.job !== 'manual') {
      reactor.job = 'manual';
      this.state.automation.mode = 'custom';
    }
    return true;
  }

  private setTarget(id: number, z: number, exploring = false): boolean {
    const s = this.state, r = s.reactors[id - 1];
    if (!r?.built || !Number.isInteger(z) || z < 1 || z > Math.min(XENON_ELEMENT, discoveredMax(s) + 1)) return false;
    if (id === 1 && z === 2 && s.firstRun) {
      if (s.firstRun.step === 'welcome' || s.firstRun.step === 'start' || s.firstRun.step === 'charge' || s.firstRun.step === 'sample') return false;
      if (s.firstRun.step !== 'helium') {
        s.firstRun = { step: 'helium', remaining: FIRST_HELIUM_SECONDS };
        if (!s.settings.handsOnGuide) s.settings.guideDismissed = true;
      }
      exploring = false;
    }
    if (r.target !== z) { r.discoveryHazard = waitingHazard(s); r.productionRemainder = D(0); }
    r.target = z; r.exploring = exploring; return true;
  }
  buy(id: number, key: Upgrade, count: number | 'max'): number {
    return this.purchase(id, key, count);
  }

  private purchase(id: number, key: Upgrade, count: number | 'max', priceScale = 1): number {
    const s = this.state, r = s.reactors[id - 1];
    if (s.firstRun?.step === 'charge') return 0;
    if (!r?.built || !(key in r.upgrades) || (key === 'capacity' && id === 1)) return 0;
    const n = count === 'max' ? maxAffordable(r, key, s.coins) : Math.max(0, Math.floor(count));
    if (!n || n > 1e7 - r.upgrades[key]) return 0;
    const cost = price(r, key, n).mul(priceScale); if (cost.gt(s.coins)) return 0;
    s.coins = Big.max(0, s.coins.minus(cost)); r.upgrades[key] += n; s.stats.purchases += n;
    if (s.stats.milestones.firstUpgrade === undefined) s.stats.milestones.firstUpgrade = s.elapsed;
    if (key === 'atoms') { s.elements[0].inventory = s.elements[0].inventory.plus(n); s.elements[0].totalProduced = s.elements[0].totalProduced.plus(n); s.stats.produced = s.stats.produced.plus(n); }
    if (id === 1 && key === 'atoms' && s.firstRun?.step === 'sample') s.firstRun = { step: 'explore' };
    if (n >= 10) this.award('bulk');
    return n;
  }
  build(id: number): boolean {
    const s = this.state, r = s.reactors[id - 1], c = REACTORS[id - 1];
    if (!r || r.built || !s.elements[c.unlock - 1].discovered || s.coins.lt(c.buildCoins) || s.data.lt(c.buildData)) return false;
    s.coins = s.coins.minus(c.buildCoins); s.data = s.data.minus(c.buildData); r.built = true;
    r.target = Math.min(XENON_ELEMENT, discoveredMax(s) + 1);
    r.exploring = s.modules.reaction && s.automation.reaction;
    if (s.modules.reaction && s.automation.mode !== 'custom') this.setMode(s.automation.mode);
    s.stats.builds++; s.stats.milestones[`reactor${id}`] = s.elapsed;
    this.award(`reactor${id}`); this.notify('info', `${c.name}已投入运行`); return true;
  }
  fundAcceleratorSegment(index: number, limit?: number): number {
    const s = this.state;
    const work = segmentReadiness(s, index);
    if (!work?.available) return 0;
    const { segment, funded } = work;
    const invested = researchContribution(s.data, segment.data - funded, limit);
    if (!invested) return 0;
    s.data = s.data.minus(invested);
    if (funded + invested === segment.data) {
      s.accelerator = { built: index + 1, commissioned: false };
      this.notify('info', '加速环完工 · ' + segment.name);
    } else s.accelerator = { ...s.accelerator, funded: funded + invested };
    return invested;
  }

  fundProject(id: ProjectId, index: number, limit?: number): number {
    const s = this.state;
    const project = projects[id];
    const { built, funded } = s.projects[id];
    const stage = project.stages[index];
    if (index !== built || !stage || !s.elements[stage.z - 1].discovered) return 0;
    const invested = researchContribution(s.data, stage.data - funded, limit);
    if (!invested) return 0;
    s.data = s.data.minus(invested);
    const finished = funded + invested === stage.data;
    s.projects = { ...s.projects, [id]: finished ? { built: built + 1, funded: 0 } : { built, funded: funded + invested } };
    if (finished && id === 'pulse') s.projectOperations.pulseCharge = Math.min(s.projectOperations.pulseCharge, pulseStationLimits(s).charge);
    return invested;
  }

  calibrateNeonSpectrum(lines: readonly number[]): boolean {
    const s = this.state;
    if (!researchCampusUnlocked(s) || !s.projects.spectroscopy.built || s.projectOperations.neonCalibrated ||
        lines.length !== NEON_REFERENCE_LINES.length || !NEON_REFERENCE_LINES.every(line => lines.includes(line))) return false;
    s.projectOperations = { ...s.projectOperations, neonCalibrated: true };
    s.data = s.data.plus(NEON_CALIBRATION_REWARD);
    return true;
  }

  startSpectrumScan(target: number): boolean {
    const s = this.state;
    const level = s.projects.spectroscopy.built;
    if (!researchCampusUnlocked(s) || !level || s.projectOperations.scan || !knownReactorSample(s, target)) return false;
    const sample = s.elements[target - 1];
    if (sample.inventory.lt(SPECTRAL_SAMPLES)) return false;
    sample.inventory = sample.inventory.minus(SPECTRAL_SAMPLES);
    const reward = spectrumReportReward(s, target, level);
    s.projectOperations = { ...s.projectOperations, scan: { target, level, remaining: SPECTRAL_SECONDS, reward } };
    return true;
  }

  claimSpectrumScan(): boolean {
    const s = this.state;
    const scan = s.projectOperations.scan;
    if (!researchCampusUnlocked(s) || !scan || scan.remaining > 0) return false;
    const reward = scan.reward ?? spectrumReward(scan.target, scan.level);
    s.data = s.data.plus(reward);
    s.projectOperations = { ...s.projectOperations, scan: undefined };
    return true;
  }

  setSeparationTarget(target: number): boolean {
    const s = this.state;
    if (!s.projects.separation.built || s.projectOperations.separationTarget === target || !knownReactorSample(s, target)) return false;
    const cost = separationCost(target);
    if (s.data.lt(cost)) return false;
    s.data = s.data.minus(cost);
    s.projectOperations = { ...s.projectOperations, separationTarget: target };
    return true;
  }

  releaseStationPulse(): boolean {
    const s = this.state;
    const limit = pulseStationLimits(s);
    if (!limit.charge || s.projectOperations.pulseHits > 0 || s.projectOperations.pulseCharge < limit.charge) return false;
    s.projectOperations = { ...s.projectOperations, pulseCharge: 0, pulseHits: limit.hits };
    return true;
  }

  commissionAccelerator(): boolean {
    const s = this.state;
    if (s.accelerator.built !== acceleratorSegments.length || s.accelerator.commissioned) return false;
    s.accelerator = { ...s.accelerator, commissioned: true };
    this.notify('info', '环形加速器已完成全环试束');
    return true;
  }

  startAcceleratorRun(target: AcceleratorTarget): boolean {
    const s = this.state;
    const { recipe, supply, ready } = acceleratorReadiness(s, target);
    if (!ready) return false;
    supply.inventory = supply.inventory.minus(recipe.units);
    s.data = s.data.minus(recipe.data);
    s.accelerator = { ...s.accelerator, runTarget: target, runRemaining: acceleratorBatch.seconds };
    this.notify('info', `已启动${element(target).name}实验`);
    return true;
  }

  lockCaesiumSignal(): boolean {
    const run = this.state.accelerator;
    if (!run.commissioned || activeAcceleratorTarget(run) !== CAESIUM_ELEMENT || run.runRemaining === undefined) return false;
    const signal = acceleratorSweep(run.runRemaining);
    if (!signal.ready) return false;
    this.captureAcceleratorSweep(signal.next);
    return true;
  }

  adjustBariumBeam(direction: -1 | 1): 'adjusted' | 'focused' | false {
    const run = this.state.accelerator;
    if (!run.commissioned || activeAcceleratorTarget(run) !== BARIUM_ELEMENT || !run.runRemaining ||
        (direction !== -1 && direction !== 1)) return false;
    const offset = bariumBeamOffset(this.state);
    const next = offset + direction;
    if (Math.abs(next) > 2) return false;
    if (next !== 0) {
      this.state.accelerator = { ...run, runOffset: next };
      return 'adjusted';
    }
    this.captureAcceleratorSweep(acceleratorSweep(run.runRemaining).next);
    return 'focused';
  }

  private captureAcceleratorSweep(next: number) {
    const run = this.state.accelerator;
    this.state.accelerator = { ...run, runRemaining: next, runLocks: (run.runLocks ?? 0) + 1, runOffset: undefined };
  }

  claimAcceleratorRun(target: AcceleratorTarget): boolean {
    const s = this.state;
    const { specimen, remaining, output, variantResearch } = acceleratorReadiness(s, target);
    if (!s.accelerator.commissioned || remaining !== 0 || (specimen.archived && !variantResearch)) return false;
    s.accelerator = { built: s.accelerator.built, commissioned: true };
    const discovered = specimen.discovered;
    if (!discovered) {
      specimen.discovered = true;
      specimen.firstDiscoveredAt = s.elapsed;
      s.stats.milestones[`element${target}`] = s.elapsed;
    }
    this.storeSamples(target, D(output));
    this.notify(discovered ? 'info' : 'discovery', `探测舱已确认 ${output} 份${element(target).name}样本`, target);
    if (variantResearch) this.observeVariant([target], true);
    return true;
  }

  research(key: Module): boolean {
    const s = this.state, c = MODULES[key];
    const prerequisite = modulePrerequisite(key);
    if (!c || s.modules[key] || (prerequisite && !s.modules[prerequisite]) || !s.elements[c.unlock - 1].discovered || s.coins.lt(c.coins) || s.data.lt(c.data)) return false;
    s.coins = s.coins.minus(c.coins); s.data = s.data.minus(c.data); s.modules[key] = true; s.automation[key] = true;
    s.stats.milestones[`module_${key}`] = s.elapsed;
    this.award('automation'); this.notify('info', `${c.name}模块已上线`); return true;
  }

  upgradeModule(key: Module): boolean {
    const s = this.state;
    const level = s.moduleLevels[key];
    const cost = industryUpgradePrice(s, key);
    if (!s.modules[key] || !cost || s.coins.lt(cost.coins) || s.data.lt(cost.data)) return false;
    s.coins = s.coins.minus(cost.coins);
    s.data = s.data.minus(cost.data);
    s.moduleLevels[key] = level + 1;
    if (s.experimentBoard?.coupon) s.experimentBoard = { ...s.experimentBoard, coupon: false };
    this.notify('info', `${MODULES[key].name}已升至 ${level + 1} 级`);
    return true;
  }
  setMode(mode: WorkMode, z = this.state.automation.target) {
    const s = this.state;
    if (!s.modules.reaction || !['explore', 'produce', 'archive'].includes(mode) || !Number.isInteger(z)) return;
    s.automation.mode = mode;
    s.automation.target = Math.max(1, Math.min(XENON_ELEMENT, discoveredMax(s), z));
    const researcher = highestReactor(s).id;
    for (const r of s.reactors) {
      if (!r.built) continue;
      r.job = mode === 'explore' ? r.id === researcher ? 'explore' : 'archive' : mode;
      if (mode === 'produce') this.setTarget(r.id, s.automation.target);
      else r.exploring = false;
    }
    this.routeJobs();
  }

  setReactorJob(id: number, job: ReactorJob, z?: number): boolean {
    const s = this.state, r = s.reactors[id - 1];
    if (!r?.built || !s.modules.reaction || !['manual', 'explore', 'produce', 'archive'].includes(job)) return false;
    if (job === 'produce') {
      const target = z ?? (s.elements[r.target - 1].discovered ? r.target : 1);
      if (!Number.isInteger(target) || !s.elements[target - 1]?.discovered || !this.setTarget(id, target)) return false;
    }
    r.job = job;
    r.exploring = false;
    s.automation.mode = 'custom';
    this.routeJobs();
    return true;
  }

  private routeJobs() {
    const s = this.state;
    if (!s.modules.reaction || !s.automation.reaction) return;
    const working = s.reactors.filter(r => r.built && r.active && r.job !== 'manual' && !assignedToSample(s, r) && !experimentProduction(s, r));
    if (!working.length) return;
    const next = discoveredMax(s) + 1;
    const stage = discoveryStage(next);
    const assigned = new Set(working.filter(r => r.job === 'produce').map(r => r.target));
    for (const r of working.reverse()) {
      if (r.job === 'produce') continue;
      if (r.job === 'explore' && (next <= 10 || (stage?.reactor === r.id && stageReadiness(s, stage).ready))) {
        this.setTarget(r.id, next, true);
        continue;
      }
      const z = this.archiveTarget(r.id, assigned, stage?.specimen);
      this.setTarget(r.id, z);
      assigned.add(z);
    }
  }

  archiveTarget(reactorId = 1, assigned: ReadonlySet<number> = new Set(), specimen?: number): number {
    const s = this.state;
    const needsCalibration = specimen !== undefined && !hasCalibration(s, specimen);
    const incomplete = s.elements.map((e, i) => ({ e, z: i + 1 }))
      .filter(({ e, z }) => z <= XENON_ELEMENT && e.discovered && !e.archived &&
        e.inventory.lt((needsCalibration && z === specimen ? ARCHIVE_UNITS : archiveUnits(z)) - e.deposited));
    if (!incomplete.length) return s.automation.target;
    const unassigned = incomplete.filter(({ z }) => !assigned.has(z));
    const available = unassigned.length ? unassigned : incomplete;
    // The current objective is finished by the most advanced device; older
    // devices then sweep the elements inside their own ranges.
    const top = highestReactor(s);
    if (reactorId === top.id && incomplete.some(({ z }) => z === XENON_ELEMENT)) return XENON_ELEMENT;
    const config = REACTORS[reactorId - 1];
    if (config) {
      const inRange = available.filter(({ z }) => z >= Math.max(1, config.anchor - 1) && z <= config.softMax);
      if (inRange.length) {
        if (specimen !== undefined && needsCalibration && inRange.some(({ z }) => z === specimen)) return specimen;
        // Work downward within the assigned range so the stage edge is not starved.
        inRange.sort((a, b) => b.z - a.z);
        return inRange[0].z;
      }
      // If this device has already cleared its range, help with the element it
      // can produce most reliably instead of idling on an impossible target.
      const best = available.map(({ z }) => ({ z, p: probability(z, reactorId) })).sort((a, b) => b.p - a.p)[0];
      if (best) return best.z;
    }
    return available[0].z;
  }
  deposit(z: number, silent = false, purpose: 'archive' | 'calibration' = 'archive'): number {
    const s = this.state, e = s.elements[z - 1];
    if (!e?.discovered || e.archived || (purpose === 'calibration' && !isCalibrationSpecimen(z))) return 0;
    const goal = archiveUnits(z);
    const limit = purpose === 'calibration' ? ARCHIVE_UNITS : goal;
    const n = Math.min(limit - e.deposited, finiteNumber(e.inventory.floor(), limit));
    if (n <= 0) return 0;
    const wasCalibrated = e.deposited >= ARCHIVE_UNITS;
    e.inventory = Big.max(0, e.inventory.minus(n)); e.deposited += n;
    this.recordExperiment('archive', n, z);
    if (e.deposited === goal) {
      e.archived = true; this.award('archive'); this.notify('archive', `${element(z).name}已正式收录 · 元素能力生效`, z);
      if (s.stats.milestones.firstArchive === undefined) s.stats.milestones.firstArchive = s.elapsed;
      if (z === 10 && s.stats.neonCompletedAt === null) { s.stats.neonCompletedAt = s.elapsed; s.stats.milestones.neonArchive = s.elapsed; this.award('complete'); this.notify('milestone', '氖档案已收录，继续向第二十号元素前进。', 10); }
      if (z === CALCIUM_ELEMENT && s.stats.calciumCompletedAt === null) {
        s.stats.calciumCompletedAt = s.elapsed; s.stats.milestones.complete = s.elapsed;
        this.award('calcium_complete');
        this.notify('milestone', '钙档案已收录，第二十号里程碑保留；下一站是锌、氪与氙，而不是终点。', CALCIUM_ELEMENT);
      }
      if (z === XENON_ELEMENT && s.stats.xeCompletedAt === null) {
        s.stats.xeCompletedAt = s.elapsed; s.stats.milestones.xeArchive = s.elapsed;
        this.award('xenon_complete');
        this.notify('milestone', '氙档案已收录，第五十四号里程碑达成；继续补齐 H–Xe 全部五十四格。', XENON_ELEMENT);
      }
      if (s.elements.slice(0, 10).every(e => e.archived)) this.award('collection');
      if (s.elements.slice(0, CALCIUM_ELEMENT).every(e => e.archived)) this.award('twenty_collection');
      if (s.stats.completedAt === null && s.elements.slice(0, XENON_ELEMENT).every(e => e.archived)) {
        s.stats.completedAt = s.elapsed; s.stats.milestones.stage54 = s.elapsed;
        this.award('fifty_four_collection');
        this.notify('complete', `H–Xe 全部 ${XENON_ELEMENT} 格档案已点亮。`, XENON_ELEMENT);
      }
    } else if (!wasCalibrated && e.deposited >= ARCHIVE_UNITS && isCalibrationSpecimen(z)) {
      this.notify('info', `${element(z).name}样本校准完成 · 正式收录 ${e.deposited}/${goal}`);
    } else if (!silent) this.notify('info', `已提交 ${n} 单位${element(z).name} · ${e.deposited}/${limit}`);
    return n;
  }
  private produce(r: ReactorState, amount: ReturnType<typeof D>, online: boolean, commissionTarget?: number) {
    if (amount.lte(0)) return;
    const s = this.state, z = commissionTarget ?? r.target, e = s.elements[z - 1];
    if (!e.discovered) {
      if (!online || z !== discoveredMax(s) + 1 || z > XENON_ELEMENT) return;
      e.discovered = true; e.firstDiscoveredAt = s.elapsed; e.firstDiscoveredReactor = r.id;
      s.discoveryWait = discoveryPreparation(z + 1);
      s.stats.milestones[`element${z}`] = s.elapsed;
      this.notify('discovery', `首次发现 · ${element(z).name} ${element(z).symbol}`, z);
      if (!s.settings.mix.includes(z) && s.settings.mix.length < 5) s.settings.mix.push(z);
      if (z === 2) this.award('helium');
      if (z === 10) { this.award('neon'); this.notify('milestone', '发现氖 · 科研园区、加速环东段与 IV 级反应器开放。', 10); }
      if (z === 18) { this.award('argon'); this.notify('milestone', '发现氩 · V 级回旋加速器与加速环北段开放。', 18); }
      if (z === CALCIUM_ELEMENT) { this.award('calcium'); this.notify('milestone', '已发现钙 · 收录后达成第二十号里程碑，VI 级同步辐射研究环已开放。', CALCIUM_ELEMENT); }
      if (z === 30) { this.award('zinc'); this.notify('milestone', '已发现锌 · 第 30 号只是中段，继续向氪与氙推进。', 30); }
      if (z === 36) { this.award('krypton'); this.notify('milestone', '发现氪 · VII 级重离子储存环与加速环西段开放。', 36); }
      if (z === XENON_ELEMENT) { this.award('xenon'); this.notify('milestone', '发现氙 · 加速环南段开放，可开始最后一段施工。', XENON_ELEMENT); }
    }
    const delivered = commissionTarget === undefined ? 0 :
      this.recordExperiment('production', finiteNumber(amount, ARCHIVE_UNITS), z, r.id);
    this.storeSamples(z, amount, delivered);
    if (online) {
      if (r.id === 1 && z === 5) this.award('impossible');
      if (r.id === 1 && z === 6) this.award('limit');
      if (r.id === 2 && z >= 8) this.award('old');
      if (z >= REACTORS[r.id - 1].softMax + 2) this.award('upstream');
    }
    if (commissionTarget === undefined && online && r.exploring && (r.job === 'manual' || s.automation.reaction) && z < XENON_ELEMENT) this.setTarget(r.id, Math.min(XENON_ELEMENT, discoveredMax(s) + 1), true);
  }
  private storeSamples(z: number, count: Amount, delivered = 0) {
    const sample = this.state.elements[z - 1];
    sample.inventory = sample.inventory.plus(count.minus(delivered));
    sample.totalProduced = sample.totalProduced.plus(count);
    this.state.stats.produced = this.state.stats.produced.plus(count);
  }
  private observeVariant(targets: readonly number[], accelerator = false) {
    const variant = rollVariant(this.state, targets, accelerator);
    if (variant) this.notify('variant', `观测到稀有变体 · ${variant.symbol} ${variant.name}`, variant.z);
  }
  canManualPulse(reactorId: number): boolean {
    const r = this.state.reactors[reactorId - 1];
    const step = this.state.firstRun?.step;
    return Number.isInteger(reactorId) && !!r?.built && r.active
      && (step === undefined || step === 'free' || (step === 'charge' && reactorId === 1));
  }

  activePulseBoost(now = Date.now()) {
    const boost = this.state.pulseBoost;
    return boost && now < boost.expiresAt ? boost : undefined;
  }

  updatePulseDrop(now: number, randomDropsAllowed: boolean) {
    if (this.pulseDrop && now >= this.pulseDrop.expiresAt + PULSE_DROP_RETRACT_MS) delete this.pulseDrop;
    if (!randomDropsAllowed || this.activePulseBoost(now) || this.pulseDrop) {
      this.nextPulseDropAt = undefined;
      return;
    }
    if (this.nextPulseDropAt === undefined) this.nextPulseDropAt = now + (45 + Math.random() * 45) * 1000;
    if (now < this.nextPulseDropAt) return;
    const kinds = Object.keys(PULSE_BOOSTS) as PulseBoostKind[];
    this.pulseDrop = {
      id: ++this.dropSequence, kind: kinds[Math.floor(Math.random() * kinds.length)],
      x: 9 + 82 * Math.random(), y: 23 + 62 * Math.random(), expiresAt: now + PULSE_DROP_MS, practice: false,
    };
    this.nextPulseDropAt = undefined;
  }

  showPracticeDrop(now = Date.now()): boolean {
    const s = this.state;
    if (s.firstRun || !s.settings.handsOnGuide || s.settings.guideDismissed ||
      s.stats.milestones.boostedPulse !== undefined || this.activePulseBoost(now)) return false;
    if (this.pulseDrop && now < this.pulseDrop.expiresAt) return false;
    this.pulseDrop = { id: ++this.dropSequence, kind: 'inspiration', x: 50, y: 44, expiresAt: now + PULSE_DROP_MS, practice: true };
    return true;
  }

  collectPulseDrop(id: number, now = Date.now()): boolean {
    const drop = this.pulseDrop;
    if (!drop || drop.id !== id || now >= drop.expiresAt || this.activePulseBoost(now)) return false;
    delete this.pulseDrop;
    this.state.pulseBoost = { kind: drop.kind, expiresAt: now + PULSE_BOOST_MS };
    this.state.stats.milestones.pulsePickup ??= this.state.elapsed;
    return true;
  }

  /** Immediate collision energy and research data, independent of simulation time. */
  manualPulse(reactorId: number, now = Date.now()) {
    if (!this.canManualPulse(reactorId)) return null;
    const s = this.state;
    const r = s.reactors[reactorId - 1];
    const bonuses = laboratoryBonuses(s);
    const operations = s.projectOperations;
    const { charge: chargeLimit } = pulseStationLimits(s);
    const stationBoosted = operations.pulseHits > 0;
    const stationCharged = !stationBoosted && chargeLimit > 0 && operations.pulseCharge === chargeLimit - 1;
    if (stationBoosted) operations.pulseHits--;
    else if (operations.pulseCharge < chargeLimit) operations.pulseCharge++;
    const energyMultiplier = D(100 + bonuses.energy + projectBonus(s, 'pulse')).div(100);
    const dataMultiplier = bonuses?.data ? D(100 + bonuses.data).div(100) : null;
    const events = Big.max(D(2), eventRate(r).mul(D('0.055')).floor());
    const baseGain = events.mul(coinPerEvent(r));
    const active = this.activePulseBoost(now);
    const effect = active && PULSE_BOOSTS[active.kind];
    const energy = baseGain.mul(energyMultiplier).mul(effect?.energy ?? 1).mul(stationBoosted ? 1 + STATION_SURGE / 100 : 1);
    if (s.elements[1].archived) s.pulseTech.echoHits = (s.pulseTech.echoHits + 1) % ECHO_HITS;
    const echo = s.elements[1].archived && s.pulseTech.echoHits === 0;
    const priorCharge = s.pulseTech.lithium;
    if (s.elements[2].archived) s.pulseTech.lithium = Math.min(priorCharge + 1, LITHIUM_CHARGE);
    const charged = priorCharge < LITHIUM_CHARGE && s.pulseTech.lithium === LITHIUM_CHARGE;
    const baseData = dataMultiplier ? events.mul(dataMultiplier) : events;
    const echoData = echo ? baseData.mul(ECHO_EXTRA_DATA_MULTIPLIER) : D(0);
    const data = baseData.mul(effect?.data ?? 1).plus(echoData);
    if (active?.kind === 'inspiration') s.stats.milestones.boostedPulse ??= s.elapsed;
    r.events = r.events.plus(events);
    s.stats.events = s.stats.events.plus(events);
    s.coins = s.coins.plus(energy);
    s.stats.earned = s.stats.earned.plus(energy);
    s.data = s.data.plus(data);
    s.stats.peak = Big.max(s.stats.peak, s.coins);
    this.recordExperiment('pulse', 1);
    if (s.stats.events.gte(1)) this.award('collision');
    if (s.firstRun?.step === 'charge' && s.coins.gte(price(r, 'atoms'))) s.firstRun = { step: 'sample' };
    this.observeVariant([r.target]);
    return { energy, data, echo, charged, stationCharged, stationBoosted };
  }

  automaticPulseBurst(reactorId: number, count: number, now = Date.now()) {
    if (!Number.isSafeInteger(count) || count < 1) return null;
    let hits = 0;
    let energy = D(0), data = D(0);
    let echo = false, charged = false, stationCharged = false, stationBoosted = false;
    for (; hits < count; hits++) {
      const pulse = this.manualPulse(reactorId, now);
      if (!pulse) break;
      energy = energy.plus(pulse.energy);
      data = data.plus(pulse.data);
      echo ||= pulse.echo;
      charged ||= pulse.charged;
      stationCharged ||= pulse.stationCharged;
      stationBoosted ||= pulse.stationBoosted;
    }
    return hits ? { hits, energy, data, echo, charged, stationCharged, stationBoosted } : null;
  }

  canReleaseLithium(reactorId: number) {
    const s = this.state;
    return this.canManualPulse(reactorId) && s.elements[2].archived && s.pulseTech.lithium === LITHIUM_CHARGE
      && s.elements[s.reactors[reactorId - 1].target - 1].discovered;
  }
  releaseLithium(reactorId: number) {
    if (!this.canReleaseLithium(reactorId)) return;
    const target = this.state.reactors[reactorId - 1].target;
    this.state.pulseTech.lithium = 0;
    const count = lithiumSampleYield(this.state, this.state.reactors[reactorId - 1], LITHIUM_SAMPLES);
    this.storeSamples(target, D(count));
    return { target, count };
  }
  completeTechniqueTrial(z: TechniqueElement, reactorId: number) {
    const s = this.state;
    if (!this.canManualPulse(reactorId) || !canTryTechnique(s, z)) return false;
    s.pulseTech.tried.push(z);
    if (z === 2) s.data = s.data.plus(TRIAL_ECHO_DATA);
    else this.storeSamples(3, D(TRIAL_LITHIUM_SAMPLES));
    return true;
  }
  startSampleContract(route: SampleRoute, supportId: number): boolean {
    const s = this.state;
    const lead = s.reactors.filter(r => r.built && r.active && !experimentProduction(s, r)).at(-1);
    const support = s.reactors[supportId - 1];
    if (!s.elements[7].discovered || s.sampleContract || !isSampleRoute(route) ||
      !lead || !support?.built || !support.active || experimentProduction(s, support) || support.id >= lead.id) return false;
    s.sampleContract = { route, lead: lead.id, support: support.id, supply: 0, scan: 0 };
    return true;
  }

  cancelSampleContract(): boolean {
    if (!this.state.sampleContract || 'answer' in this.state.sampleContract) return false;
    delete this.state.sampleContract;
    return true;
  }

  revealSampleContract(guess: SampleAnswer): boolean {
    const s = this.state, contract = s.sampleContract;
    if (!contract || 'answer' in contract || !sampleReady(contract) || !isSampleAnswer(guess)) return false;
    const answer = sampleAnswer(s.seed);
    const reward = SAMPLE_ROUTES[contract.route].reward;
    if (contract.route === 'hydrogen') {
      s.coins = s.coins.plus(reward);
      s.stats.earned = s.stats.earned.plus(reward);
      s.stats.peak = Big.max(s.stats.peak, s.coins);
    } else {
      s.data = s.data.plus(reward);
    }
    if (guess === answer) s.data = s.data.plus(SAMPLE_GUESS_BONUS);
    s.sampleContract = { route: contract.route, answer, guess };
    this.notify('info', `异常样本已确认 · ${element(answer).name}`);
    return true;
  }

  startExperiment(index: number, reactorId?: number): boolean {
    const board = this.state.experimentBoard;
    const offer = Number.isInteger(index) && board?.offers[index];
    if (!board || !offer || board.active || board.cooldown > 0 || !isOfferAvailable(this.state, offer)) return false;
    const active: NonNullable<ExperimentBoard['active']> = { index, remaining: EXPERIMENT_SECONDS, progress: 0 };
    if (offer.kind === 'production') {
      const choice = productionPlans(this.state, offer).find(plan => plan.reactor.id === (reactorId ?? offer.reactor));
      if (!choice?.enabled) return false;
      active.reactor = choice.reactor.id;
      active.fraction = 0;
    }
    this.state.experimentBoard = { ...board, active, result: undefined };
    return true;
  }

  cancelExperiment(): boolean {
    const board = this.state.experimentBoard, active = board?.active;
    if (!board || !active || active.progress >= board.offers[active.index].goal) return false;
    this.finishExperiment(board, 'cancelled');
    return true;
  }

  claimExperiment(): boolean {
    const s = this.state, board = s.experimentBoard, active = board?.active;
    if (!board || !active) return false;
    const offer = board.offers[active.index];
    if (active.progress < offer.goal) return false;
    const { kind, amount } = offer.reward;
    const coupon = kind === 'discount' && !board.coupon && availableIndustryUpgrade(s);
    if (kind === 'energy') {
      s.coins = s.coins.plus(amount);
      s.stats.earned = s.stats.earned.plus(amount);
      s.stats.peak = Big.max(s.stats.peak, s.coins);
    } else if (!coupon) s.data = s.data.plus(amount);
    const delivery = offer.kind === 'production' && active.reactor
      ? { reactor: active.reactor, z: offer.z, count: active.progress } : board.delivery;
    this.finishExperiment({ ...board, coupon: board.coupon || coupon, delivery }, 'claimed');
    this.notify('info', coupon ? '试验委托奖励 · 工业升级券已领取' :
      `试验委托奖励 · +${amount.toLocaleString('zh-CN')} ${kind === 'energy' ? '碰撞能' : '研究数据'}`);
    return true;
  }

  private finishExperiment(board: ExperimentBoard, result: NonNullable<ExperimentBoard['result']>) {
    this.state.experimentBoard = { ...board, active: undefined, cooldown: NEXT_EXPERIMENT_SECONDS, result };
  }

  private recordExperiment(kind: ExperimentOffer['kind'], amount: number, z?: number, reactor?: number) {
    const board = this.state.experimentBoard, active = board?.active;
    if (!board || !active || active.remaining <= 0) return 0;
    const offer = board.offers[active.index];
    if (offer.kind !== kind || ('z' in offer && offer.z !== z) || (offer.kind === 'production' && active.reactor !== reactor)) return 0;
    const credit = Math.min(amount, offer.goal - active.progress);
    active.progress += credit;
    return credit;
  }

  private advanceExperiments(seconds: number) {
    const s = this.state, board = s.experimentBoard;
    if (!s.reactors[1].built) return;
    if (!board) {
      s.experimentBoard = nextExperimentRound(s, 1, false);
      return;
    }
    if (board.cooldown > 0) {
      board.cooldown = Math.max(0, board.cooldown - seconds);
      if (board.cooldown <= 1e-9) {
        s.experimentBoard = { ...nextExperimentRound(s, board.round + 1, board.coupon), delivery: board.delivery };
      }
    } else if (board.active && board.active.progress < board.offers[board.active.index].goal) {
      board.active.remaining = Math.max(0, board.active.remaining - seconds);
      if (board.active.remaining <= 1e-9) this.finishExperiment(board, 'expired');
    }
  }

  /** The sole authority for automatic income. Canvas never calls this method. */
  step(seconds: number, online = true, allowDiscovery = online) {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    const s = this.state; s.elapsed += seconds;
    if (online) {
      this.advanceExperiments(seconds);
      const scan = s.projectOperations.scan;
      if (scan && researchCampusUnlocked(s)) scan.remaining = scan.remaining - seconds > 1e-9 ? scan.remaining - seconds : 0;
      const { runRemaining } = s.accelerator;
      if (runRemaining !== undefined && runRemaining > 0) {
        const remaining = Math.max(0, runRemaining - seconds);
        s.accelerator.runRemaining = remaining;
        if (s.accelerator.runOffset !== undefined && acceleratorSweep(remaining).phase !== acceleratorSweep(runRemaining).phase) {
          s.accelerator.runOffset = undefined;
        }
      }
    }
    this.routeJobs();
    // Keep the target fixed during this tick, even when another device has
    // just discovered it and advances to the next element.
    const discoveryTarget = online && allowDiscovery ? discoveredMax(s) + 1 : 0;
    const sample = s.sampleContract;
    const scanFluorine = discoveryTarget === 9 && sample && !('answer' in sample) && !sampleReady(sample);
    let discoverySeconds = seconds;
    if (s.discoveryWait > 0 && discoveryTarget && (
      (scanFluorine && s.reactors[sample.lead - 1].active) ||
      s.reactors.some(r => r.built && r.active && r.target === discoveryTarget && !experimentProduction(s, r))
    )) {
      discoverySeconds = Math.max(0, seconds - s.discoveryWait);
      s.discoveryWait = Math.max(0, s.discoveryWait - seconds);
    }
    const bonuses = laboratoryBonuses(s);
    const energyMultiplier = bonuses?.energy ? D(100 + bonuses.energy).div(100) : null;
    const dataMultiplier = bonuses?.data ? D(100 + bonuses.data).div(100) : null;
    const variantTargets = online && canRollVariant(s) ? new Set<number>() : undefined;
    for (const r of s.reactors) {
      if (!r.built || !r.active) continue;
      const rate = eventRate(r);
      const events = rate.mul(seconds);
      const baseGain = events.mul(coinPerEvent(r));
      const gain = energyMultiplier ? baseGain.mul(energyMultiplier) : baseGain;
      r.events = r.events.plus(events); s.stats.events = s.stats.events.plus(events);
      s.coins = s.coins.plus(gain); s.stats.earned = s.stats.earned.plus(gain);
      s.data = s.data.plus(dataMultiplier ? events.mul(dataMultiplier) : events);
      if (s.stats.events.gte(1)) this.award('collision');
      if (assignedToSample(s, r)) continue;
      const commission = experimentProduction(s, r);
      const target = commission?.offer.z ?? r.target;
      const e = s.elements[target - 1];
      if (!e.discovered) {
        if (r.target !== discoveryTarget || discoverySeconds <= 0 || scanFluorine) continue;
        const stage = discoveryStage(r.target);
        if (stage) {
          if (r.id !== stage.reactor || !stageReadiness(s, stage).ready) continue;
          const progress = observationProgress(s, r.target) + observationRate(r, stage, r.target, rate) * discoverySeconds;
          if (progress >= 1 - 1e-12) {
            delete s.observation;
            this.produce(r, D(1), true);
          } else s.observation = { z: r.target, progress };
          continue;
        }
        if (r.id === 1 && r.target === 2 && s.firstRun) {
          if (s.firstRun.step === 'helium') {
            s.firstRun.remaining = Math.max(0, s.firstRun.remaining - discoverySeconds);
            if (s.firstRun.remaining <= 1e-9) {
              r.exploring = false;
              this.produce(r, D(1), true);
              delete s.firstRun;
            }
          }
          continue;
        }
        // Exponential survival clock: genuine online probability, independent of visual frames.
        const hazard = firstDiscoveryRate(r, rate).mul(discoverySeconds);
        if (hazard.gte(r.discoveryHazard)) { this.produce(r, D(1), true); r.discoveryHazard = waitingHazard(s); }
        else r.discoveryHazard -= hazard.toNumber();
      } else {
        const p = probability(target, r.id);
        const bonus = bonuses.production + separationBonus(s, target);
        const parallel = s.modules.reaction && s.automation.reaction ? productionParallel(r.id, s.moduleLevels.reaction) : 1;
        const expected = events.mul(p).mul(parallel);
        let count;
        const fixedProduction = !online || expected.gte(1e8);
        if (fixedProduction) {
          // Offline and massive batches settle by expectation, preserving fractions.
          count = expected;
        } else if (events.lt(1000) && parallel === 1) {
          const total = events.plus(r.eventRemainder), attempts = total.floor().toNumber(); r.eventRemainder = total.minus(attempts);
          let hits = 0; for (let i = 0; i < attempts; i++) { // bounded to < 1000 trials
            // Use the same serializable RNG as discovery clocks.
            if (random(s) < p) hits++;
          }
          count = D(hits);
        } else count = D(poisson(s, expected.toNumber()));
        if (fixedProduction || bonus) {
          // Online bonuses add to actual production. They never alter first discovery odds.
          const total = (bonus ? count.plus(count.mul(D(bonus).div(100))) : count).plus(commission ? D(commission.active.fraction ?? 0) : r.productionRemainder);
          count = total.floor();
          const fraction = total.minus(count);
          if (commission) commission.active.fraction = Math.min(.9999999999999999, fraction.toNumber());
          else r.productionRemainder = fraction;
        }
        if (variantTargets && count.gt(0) && hasUnobservedVariant(s, target)) variantTargets.add(target);
        this.produce(r, count, online, commission?.offer.z);
      }
    }
    if (variantTargets?.size) this.observeVariant([...variantTargets]);
    if (online) advanceSampleContract(s, seconds);
    s.stats.peak = Big.max(s.stats.peak, s.coins);
    if (s.modules.feed && s.automation.feed) {
      const reactors = s.automation.feedScope === 'all' ? s.reactors.filter(r => r.built && r.active).reverse() : [highestReactor(s)];
      const priceScale = (100 - feedDiscount(s.moduleLevels.feed)) / 100;
      for (const r of reactors) {
        // Recompute the budget for each line so the combined purchases respect the reserve.
        const budget = Big.max(0, s.coins.minus(s.automation.reserve));
        let n = usefulAtomPurchase(r, budget.div(priceScale));
        if (n > 0 && price(r, 'atoms', n).mul(priceScale).gt(budget)) n--;
        if (n > 0) this.purchase(r.id, 'atoms', n, priceScale);
      }
    }
    if (s.modules.allocation && s.automation.allocation) {
      if (s.automation.allocationScope === 'all') {
        for (let z = 1; z <= PLAYABLE_ELEMENTS; z++) this.autoFile(z);
      } else {
        const stage = discoveryStage(discoveredMax(s) + 1);
        if (stage) this.autoFile(stage.specimen, 'calibration');
      }
    }
  }

  private autoFile(z: number, purpose: 'archive' | 'calibration' = 'archive') {
    const rebateUnits = Math.max(0, ARCHIVE_UNITS - this.state.elements[z - 1].deposited);
    const submitted = this.deposit(z, true, purpose);
    const bonus = Math.min(submitted, rebateUnits) * filingDataPerSample(z, this.state.moduleLevels.allocation);
    if (bonus > 0) this.state.data = this.state.data.plus(bonus);
  }
  advance(seconds: number, online = true, allowDiscovery = online) {
    const duration = Math.max(0, Math.min(OFFLINE_LIMIT, Number.isFinite(seconds) ? seconds : 0));
    // Online fixed chunks keep automation responsive; offline uses bounded minute chunks.
    const chunk = online ? 1 : 60;
    let remaining = duration;
    while (remaining > 1e-9) {
      const dt = Math.min(chunk, remaining);
      this.step(dt, online, allowDiscovery);
      remaining -= dt;
    }
    return duration;
  }
  offline(now = Date.now()) {
    const s = this.state, before = s.coins, produced = s.stats.produced;
    const seconds = this.advance(Math.max(0, (now - s.savedAt) / 1000), false); s.savedAt = now;
    return { seconds, coins: s.coins.minus(before), produced: s.stats.produced.minus(produced) };
  }
}

