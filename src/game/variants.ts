import { variantsFor, type ElementVariant } from '../data/variants';
import { random } from './rng';
import type { GameState } from './types';

export const VARIANT_ROLL_INTERVAL = 1;
export const VARIANT_DROP_PAUSE = 24;
export const VARIANT_MAX_PITY = 136;
const BASE_CHANCE = .008;
const PITY_START = 30;
const PITY_STEP = .00065;
const MAX_CHANCE = .075;

export function variantChance(pity: number) {
  return Math.min(MAX_CHANCE, BASE_CHANCE + Math.max(0, pity - PITY_START) * PITY_STEP);
}

export function hasUnobservedVariant(state: GameState, z: number) {
  return state.elements[z - 1]?.discovered && variantsFor(z).some(variant => !state.variants?.includes(variant.id));
}

export function canRollVariant(state: GameState) {
  return !state.firstRun && state.elapsed >= (state.variantNextRollAt ?? 0);
}

export function rollVariant(state: GameState, targets: readonly number[], accelerator = false): ElementVariant | undefined {
  // Accelerator runs are deliberate multi-second batches, available even while ordinary production is running.
  if (!accelerator && !canRollVariant(state)) return;
  const candidates = targets.flatMap(z => state.elements[z - 1]?.discovered
    ? variantsFor(z).filter(variant => !state.variants?.includes(variant.id)) : []);
  if (!candidates.length) return;
  // Keep variant draws separate from the core discovery and production sequence.
  const rng = { rng: state.variantRng ?? ((state.seed ^ 0x6fb5a267) >>> 0) };
  const pity = state.variantPity ?? 0;
  const opportunities = accelerator ? 12 : 1;
  const probability = 1 - (1 - variantChance(pity)) ** opportunities;
  const found = random(rng) < probability
    ? candidates.length === 1 ? candidates[0] : candidates[Math.floor(random(rng) * candidates.length)]
    : undefined;
  state.variantRng = rng.rng;
  state.variantPity = found ? 0 : Math.min(VARIANT_MAX_PITY, pity + opportunities);
  if (!accelerator || found) state.variantNextRollAt = state.elapsed + (found ? VARIANT_DROP_PAUSE : VARIANT_ROLL_INTERVAL);
  if (found) state.variants = [...(state.variants ?? []), found.id];
  return found;
}
