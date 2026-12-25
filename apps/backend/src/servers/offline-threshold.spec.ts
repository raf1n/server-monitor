import { offlineAfterMs } from './offline-threshold';

describe('offlineAfterMs', () => {
  it.each([
    [10_000, 60_000],
    [60_000, 180_000],
    [undefined, 180_000],
    [null, 180_000],
    [-5, 180_000],
    [0, 180_000],
  ])('interval %p -> %p', (interval, expected) => {
    expect(offlineAfterMs(interval)).toBe(expected);
  });
});
