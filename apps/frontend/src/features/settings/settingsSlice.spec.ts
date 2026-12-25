import { describe, expect, it } from "vitest";
import reducer, { mergeSettings, toBackendSettings, updateSetting } from "./settingsSlice";

const initial = reducer(undefined, { type: "init" });

describe("settings names", () => {
  it("saves notification addresses under the names the backend reads", () => {
    const state = reducer(
      initial,
      updateSetting({ key: "notificationDiscord", value: "https://discord.test/hook" }),
    );
    const saved = toBackendSettings(state.settings);
    expect(saved["notification.discord"]).toBe("https://discord.test/hook");
    expect(saved).toHaveProperty(["notification.email"]);
    expect(saved).toHaveProperty(["notification.telegram.bot_token"]);
    expect(saved["threshold.cpu.critical"]).toBe("85");
    expect(saved.compactMode).toBe("false");
    expect(saved).not.toHaveProperty("notificationDiscord");
  });

  it("prefers the current name when an old one is still stored", () => {
    const state = reducer(
      initial,
      mergeSettings({ "notification.email": "new@x.test", notificationEmail: "old@x.test" }),
    );
    expect(state.settings.notificationEmail).toBe("new@x.test");
  });
});
