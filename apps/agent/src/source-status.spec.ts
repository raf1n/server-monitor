import { expect, it } from "vitest";
import { statusFromError } from "./source-status";

it.each([
  ["EACCES", "no_permission"],
  ["ENOENT", "not_running"],
  ["ECONNREFUSED", "not_running"],
  ["ETIMEDOUT", "error"],
])("reads %s as %s", (code, status) => {
  expect(statusFromError(Object.assign(new Error(), { code }))).toBe(status);
});
