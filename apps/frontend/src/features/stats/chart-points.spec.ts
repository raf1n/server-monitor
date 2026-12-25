import { describe, expect, it } from "vitest";
import { appendPoint } from "./chart-points";

const point = (timestamp: number) => ({
  timestamp,
  cpu: 1,
  memory: 1,
  disk: 1,
  networkIn: 1,
  networkOut: 1,
});
const HOUR = 3_600_000;

describe("appendPoint", () => {
  it("keeps the whole day while live points arrive every 10 seconds", () => {
    const start = 1_000 * HOUR;
    let points = Array.from({ length: 96 }, (_, i) => point(start + (i * HOUR) / 4));
    for (let t = start + 24 * HOUR; t < start + 25 * HOUR; t += 10_000) {
      points = appendPoint(points, point(t), "24h");
    }
    const last = points[points.length - 1].timestamp;
    expect(last - points[0].timestamp).toBeGreaterThan(23 * HOUR);
    expect(points.length).toBeLessThanOrEqual(98);
  });

  it("adds every point on the 5 minute chart", () => {
    expect(appendPoint([point(0)], point(10_000), "5m")).toHaveLength(2);
  });

  it("drops points that have left the range", () => {
    expect(appendPoint([point(0)], point(400_000), "5m")).toEqual([point(400_000)]);
  });
});
