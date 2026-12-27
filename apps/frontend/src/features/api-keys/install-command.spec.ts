import { expect, it } from "vitest";
import { installCommand } from "./install-command";

it("installs an agent that reports under the server ID of its key", () => {
  expect(installCommand("https://m.example", "sm_1", "srv-a")).toBe(
    "curl -fsSL https://m.example/install.sh | bash -s -- --api-url https://m.example --api-key sm_1 --server-id 'srv-a'",
  );
});
