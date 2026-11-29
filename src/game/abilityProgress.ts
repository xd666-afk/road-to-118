import { getElementAbility, type AbilityChannel } from './elementAbilities';
import { archiveUnits, productionParallel } from './config';
import { eventRate, probability } from './economy';
import { Big, D } from './numbers';
import { projectBonus, separationBonus, spectrumReward } from './projects';
import type { GameState, ReactorState } from './types';
import { variantById } from '../data/variants';

export function abilityBonuses(progress: { elements: readonly { archived: boolean }[]; variants?: readonly string[] }): Record<AbilityChannel, number> {
  const bonuses = { energy: 0, data: 0, production: 0 };
  progress.elements.forEach((element, index) => {
    if (!element.archived) return;
    const ability = getElementAbility(index + 1);
    if (ability) bonuses[ability.channel] += ability.percent;
  });
  for (const id of progress.variants ?? []) {
    const variant = variantById(id);
    if (variant) bonuses[variant.channel] += variant.percent;
  }
  return bonuses;
}

export function laboratoryBonuses(state: GameState) {
  const bonuses = abilityBonuses(state);
  bonuses.data += projectBonus(state, 'spectroscopy');
  bonuses.production += projectBonus(state, 'separation');
  return bonuses;
}

export function lithiumSampleYield(state: GameState, reactor: ReactorState, minimum: number): number {
  const target = reactor.target;
  const batch = state.modules.reaction && state.automation.reaction
    ? productionParallel(reactor.id, state.moduleLevels.reaction) : 1;
  const bonus = laboratoryBonuses(state).production + separationBonus(state, target);
  const samples = eventRate(reactor).mul(probability(target, reactor.id)).mul(batch)
    .mul(D(100 + bonus).div(100)).mul(8).floor();
  const cap = Math.max(minimum, Math.floor(archiveUnits(target) / 10));
  return Big.max(minimum, Big.min(cap, samples)).toNumber();
}

export function spectrumReportReward(state: GameState, target: number, level: number) {
  const rate = state.reactors.reduce((total, reactor) => total.plus(eventRate(reactor)), D(0));
  const dataRate = rate.mul(D(100 + laboratoryBonuses(state).data).div(100));
  const equivalentSeconds = (7 + target / 18) * level;
  return Big.max(spectrumReward(target, level), dataRate.mul(equivalentSeconds).floor());
}
