import { expect, it } from "vitest";
import { installCommand } from "./install-command";

it("adds the server ID only when the key is limited to one server", () => {
  expect(installCommand("https://m.example", "sm_1")).toBe(
    "curl -fsSL https://m.example/install.sh | bash -s -- --api-url https://m.example --api-key sm_1",
  );
  expect(installCommand("https://m.example", "sm_1", "srv-a")).toMatch(/ --server-id 'srv-a'$/);
});
