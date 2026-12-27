import { expect, it } from "vitest";
import { maskSecrets } from "./mask-secrets";

it.each([
  "DB_PASSWORD=hunter2",
  'login {"user":"a","password":"hunter2 x"}',
  '"{\\"token\\":\\"hunter2\\"}"',
  "apiKey: 'hunter2'",
  "postgres://admin:hunter2@db:5432/shop",
  "GET /cb?access_token=hunter2&x=1",
  "Authorization: Bearer hunter2hunter2",
  "Set-Cookie=hunter2; Path=/",
])("masks the secret in %s", (line) => {
  const masked = maskSecrets(line);
  expect(masked).not.toContain("hunter2");
  expect(masked).toContain("***");
});

it("masks known kinds of keys without a name", () => {
  const jwt = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl";
  expect(maskSecrets(`got ${jwt} from x`)).toBe("got *** from x");
  expect(maskSecrets(`key sm_${"a1".repeat(32)}`)).toBe("key ***");
});

it("leaves normal lines alone", () => {
  const line = "2026-12-27T10:00:00Z GET https://example.com:8080/users/5 200 12ms";
  expect(maskSecrets(line)).toBe(line);
});
