import { VARIANT_BONUS_LABELS, variantsFor } from '../data/variants';

export default function VariantCards({ z, collected }: { z: number; collected?: readonly string[] }) {
  const catalog = variantsFor(z);
  if (!catalog.length) return null;
  const entries = catalog.filter(variant => collected?.includes(variant.id));
  return <section className="variant-section" aria-label="稀有变体">
    <h3>稀有变体</h3>
    {entries.map(variant => <article className="variant-card" key={variant.id}>
      <span className="variant-symbol">{variant.symbol}</span>
      <div>
        <h4>{variant.name}<small>{variant.kind === 'isotope' ? '同位素' : '同素异形体'}</small></h4>
        <p>{variant.story}</p>
        <small className="variant-bonus">+{variant.percent}% {VARIANT_BONUS_LABELS[variant.channel]} · 已生效</small>
      </div>
    </article>)}
    {entries.length < catalog.length && <p className="variant-hint"><span aria-hidden="true">✧</span>尚有未观测变体</p>}
  </section>;
}
