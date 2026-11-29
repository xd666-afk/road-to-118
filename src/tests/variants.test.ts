import { expect, test } from 'vitest';
import { VARIANTS } from '../data/variants';
import { abilityBonuses } from '../game/abilityProgress';
import { acceleratorBatch, acceleratorRecipes, acceleratorSegments } from '../game/accelerator';
import { CAESIUM_ELEMENT, XENON_ELEMENT, archiveUnits } from '../game/config';
import { Engine, createState } from '../game/engine';
import { D } from '../game/numbers';
import { deserialize, serialize } from '../game/save';
import { rollVariant, variantChance, VARIANT_DROP_PAUSE, VARIANT_MAX_PITY } from '../game/variants';

test('rolls reproducibly, preserves the core RNG, and cannot duplicate variants', () => {
  const first = createState(74);
  first.variantRng = 35;
  first.variantPity = 20;
  const restored = deserialize(serialize(first));
  const originalRng = first.rng;
  const result = rollVariant(first, [1]);
  expect(result?.id).toBe('h-2');
  expect(rollVariant(restored, [1])).toEqual(result);
  expect(first.variants).toEqual(restored.variants);
  expect(first.variantRng).toBe(restored.variantRng);
  expect(first.rng).toBe(originalRng);
  expect(first.variantPity).toBe(0);
  expect(first.variantNextRollAt).toBe(VARIANT_DROP_PAUSE);
  first.elapsed = VARIANT_DROP_PAUSE;
  const previousRng = first.variantRng;
  expect(rollVariant(first, [1, 2])).toBeUndefined();
  expect(first.variantRng).toBe(previousRng);
});

test('increases pity on eligible misses, caps it, and throttles repeat draws', () => {
  const state = createState(85);
  state.variantRng = 1;
  state.variantPity = VARIANT_MAX_PITY - 1;
  expect(variantChance(35)).toBeGreaterThan(variantChance(0));
  expect(variantChance(1_000)).toBe(variantChance(VARIANT_MAX_PITY));
  expect(variantChance(VARIANT_MAX_PITY)).toBeLessThan(.1);
  expect(rollVariant(state, [1])).toBeUndefined();
  expect(state.variantPity).toBe(VARIANT_MAX_PITY);
  const afterMiss = state.variantRng;
  expect(rollVariant(state, [1])).toBeUndefined();
  expect(state.variantRng).toBe(afterMiss);
  state.elapsed = 1;
  state.variantRng = 1;
  expect(rollVariant(state, [1])).toBeUndefined();
  expect(state.variantPity).toBe(VARIANT_MAX_PITY);
});

test('online production and collisions roll, while offline gains are excluded', () => {
  const engine = new Engine(createState(37));
  expect(engine.target(1, 1)).toBe(true);
  engine.state.variantRng = 35;
  engine.step(10, false);
  expect(engine.state.elements[0].inventory.gt(0)).toBe(true);
  expect(engine.state.variants).toEqual([]);
  expect(engine.state.variantRng).toBe(35);
  engine.step(10);
  expect(engine.state.variants).toEqual(['h-2']);
  expect(engine.state.notices).toContainEqual(expect.objectContaining({ kind: 'variant', z: 1 }));

  const manual = new Engine(createState(38));
  manual.state.variantRng = 35; // The default target, He, is still undiscovered.
  manual.manualPulse(1);
  expect(manual.state.variantRng).toBe(35);
  expect(manual.target(1, 1)).toBe(true);
  manual.manualPulse(1);
  expect(manual.state.variants).toEqual(['h-2']);

  const automatic = new Engine(createState(38));
  automatic.target(1, 1);
  automatic.state.variantRng = 1;
  automatic.automaticPulseBurst(1, 50);
  expect(automatic.state.variantPity).toBe(1);
});

test('restores v0.19.0 fields with safe defaults and validates collectible state on round trips', () => {
  const original = createState(510, 1000);
  original.coins = D('400.75');
  original.elapsed = 180;
  original.reactors[0].upgrades.speed = 3;
  const oldSave = JSON.parse(serialize(original, 1000));
  delete oldSave.variants;
  delete oldSave.variantPity;
  delete oldSave.settings.labTicker;
  const restored = deserialize(JSON.stringify(oldSave));
  expect(restored.variants).toEqual([]);
  expect(restored.variantPity).toBe(0);
  expect(restored.settings.labTicker).toBe(true);
  expect(restored.coins.eq(original.coins)).toBe(true);
  expect(restored.rng).toBe(original.rng);
  expect(restored.reactors[0].upgrades.speed).toBe(3);

  oldSave.settings.labTicker = false;
  oldSave.variants = ['h-2', 'h-2', 'white-phosphorus', 'unknown', 6, null];
  oldSave.variantPity = 300;
  oldSave.variantRng = 0;
  oldSave.variantNextRollAt = 192.5;
  const filtered = deserialize(JSON.stringify(oldSave));
  expect(filtered).toMatchObject({ variants: ['h-2'], variantPity: VARIANT_MAX_PITY, variantRng: 0, variantNextRollAt: 192.5 });
  expect(filtered.settings.labTicker).toBe(false);
  expect(deserialize(serialize(filtered))).toMatchObject({ variants: ['h-2'], variantRng: 0, variantNextRollAt: 192.5 });
});

test('adds each variant bonus independently of the main archive', () => {
  expect(new Set(VARIANTS.map(variant => variant.id)).size).toBe(14);
  const state = createState(46);
  state.elements.slice(0, 6).forEach(row => { row.discovered = true; });
  state.variants = ['h-2', 'li-7', 'c-14', 'diamond'];
  expect(abilityBonuses(state)).toEqual({ energy: 2, data: 2, production: 4 });
  const engine = new Engine(state);
  const hydrogen = state.elements[0];
  hydrogen.inventory = hydrogen.totalProduced = D(archiveUnits(1));
  engine.deposit(1);
  expect(abilityBonuses(state)).toEqual({ energy: 5, data: 2, production: 4 });
});

test('allows an archived caesium specimen to be scanned for its variant after reload', () => {
  const state = createState(92);
  state.elements.slice(0, CAESIUM_ELEMENT).forEach(row => { row.discovered = true; });
  const specimen = state.elements[CAESIUM_ELEMENT - 1];
  Object.assign(specimen, { archived: true, deposited: archiveUnits(CAESIUM_ELEMENT), totalProduced: D(archiveUnits(CAESIUM_ELEMENT)) });
  state.accelerator = { built: acceleratorSegments.length, commissioned: true };
  const recipe = acceleratorRecipes[CAESIUM_ELEMENT];
  state.elements[XENON_ELEMENT - 1].inventory = state.elements[XENON_ELEMENT - 1].totalProduced = D(recipe.units * 2);
  state.data = D(recipe.data * 2);
  state.reactors[0].active = false;
  state.variantRng = 35;
  let engine = new Engine(state);
  expect(engine.startAcceleratorRun(CAESIUM_ELEMENT)).toBe(true);
  engine = new Engine(deserialize(serialize(state)));
  engine.step(acceleratorBatch.seconds);
  expect(engine.claimAcceleratorRun(CAESIUM_ELEMENT)).toBe(true);
  expect(engine.state.variants).toEqual(['cs-133']);
  expect(engine.state.elements[CAESIUM_ELEMENT - 1].archived).toBe(true);
  expect(engine.startAcceleratorRun(CAESIUM_ELEMENT)).toBe(false);
});
