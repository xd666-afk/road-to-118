import { expect, test } from 'vitest';
import { LAB_TICKER_ERAS, labTickerEra } from '../data/labTicker';

test('selects the lab ticker era at both ends of every progression band', () => {
  const bands = [[1, 4], [5, 10], [11, 20], [21, 36], [37, 56]];
  bands.forEach(([start, end], index) => {
    expect(labTickerEra(start)).toBe(LAB_TICKER_ERAS[index]);
    expect(labTickerEra(end)).toBe(LAB_TICKER_ERAS[index]);
    expect(LAB_TICKER_ERAS[index].lines.length).toBeGreaterThanOrEqual(5);
  });
});
