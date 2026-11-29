import type { AbilityChannel } from '../game/elementAbilities';

export interface ElementVariant {
  id: string;
  z: number;
  name: string;
  symbol: string;
  kind: 'isotope' | 'allotrope';
  story: string;
  channel: AbilityChannel;
  percent: 2;
}

export const VARIANTS: readonly ElementVariant[] = [
  { id: 'h-2', z: 1, name: '氘', symbol: '²H', kind: 'isotope', story: '氘的原子核比普通氢多一个中子，重水中的氢就是氘。', channel: 'production', percent: 2 },
  { id: 'he-3', z: 2, name: '氦-3', symbol: '³He', kind: 'isotope', story: '氦-3 的原子核只有一个中子，这种同位素可用于探测中子。', channel: 'data', percent: 2 },
  { id: 'li-7', z: 3, name: '锂-7', symbol: '⁷Li', kind: 'isotope', story: '天然锂中含量最多的同位素，原子核有三个质子和四个中子。', channel: 'energy', percent: 2 },
  { id: 'c-14', z: 6, name: '碳-14', symbol: '¹⁴C', kind: 'isotope', story: '曾经活过的材料会逐渐失去碳-14，测量它的余量可以帮助推算年代。', channel: 'data', percent: 2 },
  { id: 'diamond', z: 6, name: '金刚石', symbol: 'C', kind: 'allotrope', story: '碳原子彼此连成立体网络，让金刚石有了远超石墨的硬度。', channel: 'production', percent: 2 },
  { id: 'ozone', z: 8, name: '臭氧', symbol: 'O₃', kind: 'allotrope', story: '每个臭氧分子包含三个氧原子，平流层的臭氧能吸收部分紫外线。', channel: 'energy', percent: 2 },
  { id: 'si-28', z: 14, name: '硅-28', symbol: '²⁸Si', kind: 'isotope', story: '科学家用富集硅-28 制成超圆硅球，通过数原子来帮助重新定义千克。', channel: 'data', percent: 2 },
  { id: 'white-phosphorus', z: 15, name: '白磷', symbol: 'P₄', kind: 'allotrope', story: '四个磷原子占据四面体的四个顶点，构成白磷的分子。', channel: 'energy', percent: 2 },
  { id: 's8', z: 16, name: '斜方硫', symbol: 'S₈', kind: 'allotrope', story: '斜方硫的晶体由八个硫原子组成的冠形分子排列而成。', channel: 'production', percent: 2 },
  { id: 'fe-56', z: 26, name: '铁-56', symbol: '⁵⁶Fe', kind: 'isotope', story: '地球上的天然铁大多是铁-56，它的原子核有三十个中子。', channel: 'energy', percent: 2 },
  { id: 'cu-63', z: 29, name: '铜-63', symbol: '⁶³Cu', kind: 'isotope', story: '天然铜约七成是铜-63，其余主要是铜的另一种稳定同位素铜-65。', channel: 'production', percent: 2 },
  // BIPM 11th CGPM (1960), Resolution 6, and 13th CGPM (1967/68), Resolution 1.
  { id: 'kr-86', z: 36, name: '氪-86', symbol: '⁸⁶Kr', kind: 'isotope', story: '1960 到 1983 年间，国际单位「米」曾由氪-86 的一条谱线波长定义。', channel: 'data', percent: 2 },
  { id: 'xe-129', z: 54, name: '氙-129', symbol: '¹²⁹Xe', kind: 'isotope', story: '陨石里由碘-129 衰变留下的氙-129，为早期太阳系保留了计时线索。', channel: 'production', percent: 2 },
  { id: 'cs-133', z: 55, name: '铯-133', symbol: '¹³³Cs', kind: 'isotope', story: '国际单位「秒」以铯-133 原子的一种跃迁频率定义。', channel: 'data', percent: 2 },
];

const byId = new Map(VARIANTS.map(variant => [variant.id, variant]));
const byElement = new Map<number, ElementVariant[]>();
for (const variant of VARIANTS) {
  const group = byElement.get(variant.z);
  if (group) group.push(variant);
  else byElement.set(variant.z, [variant]);
}

export function variantById(id: string): ElementVariant | undefined { return byId.get(id); }
export function variantsFor(z: number): readonly ElementVariant[] { return byElement.get(z) ?? []; }

export const VARIANT_BONUS_LABELS: Record<AbilityChannel, string> = {
  energy: '碰撞能', data: '研究数据', production: '样本产量',
};
