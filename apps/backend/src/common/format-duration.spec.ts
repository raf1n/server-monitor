import { formatDuration } from './format-duration';

const MIN = 60_000;

describe('formatDuration', () => {
  it.each([
    [30_000, 'less than a minute'],
    [MIN, '1 minute'],
    [6.5 * MIN, '6 minutes'],
    [60 * MIN, '1 hour'],
    [125 * MIN, '2 hours 5 minutes'],
    [24 * 60 * MIN, '1 day'],
    [50 * 60 * MIN, '2 days 2 hours'],
  ])('%p -> %p', (ms, text) => expect(formatDuration(ms)).toBe(text));
});
