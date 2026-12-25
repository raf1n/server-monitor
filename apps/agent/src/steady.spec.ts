import { expect, it, vi } from "vitest";
import { steady } from "./steady";

vi.spyOn(console, "warn").mockImplementation(() => undefined);

it("returns the last good value when a read hangs, and does not start it twice", async () => {
  const read = vi.fn<() => Promise<number>>().mockResolvedValueOnce(7);
  read.mockReturnValue(new Promise(() => undefined));
  const get = steady("disk", read, 0, 20);

  expect(await get()).toBe(7);
  expect(await get()).toBe(7);
  expect(await get()).toBe(7);
  expect(read).toHaveBeenCalledTimes(2);
});

it("returns the last good value when a read fails, then recovers", async () => {
  const read = vi.fn().mockRejectedValueOnce(new Error("no")).mockResolvedValueOnce(3);
  const get = steady("cpu", read, 0, 20);

  expect(await get()).toBe(0);
  expect(await get()).toBe(3);
});
