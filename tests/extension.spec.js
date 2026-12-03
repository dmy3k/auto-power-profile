import AutoPowerProfile from "../extension.js";

import { DeviceState, DeviceLevel } from "./__mocks__/gi/UPowerGlib.js";
import {
  UpowerProxyMock,
  PowerProfilesProxyMock,
  SettingsMock,
  LinePowerProxyMock
} from "./__mocks__/gi/Gio.js";
import { Extension } from "./__mocks__/resource/org/gnome/shell/extensions/extension.js";
import { PowerProfilesDbus } from "../lib/powerProfilesDbus.js";

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

beforeEach(() => {
  // Reset mock state without triggering handlers
  UpowerProxyMock._state.state = DeviceState.DISCHARGING;
  UpowerProxyMock._state.online = false;
  UpowerProxyMock._state.percentage = 24;
  UpowerProxyMock._state.warningLevel = DeviceLevel.LOW;
  UpowerProxyMock._state.energyRate = 0;
  UpowerProxyMock._state.handlers = [];

  LinePowerProxyMock._state.online = false;
  LinePowerProxyMock._state.handlers = [];

  Extension._mock.state.ac = "performance";
  Extension._mock.state.bat = "balanced";
  Extension._mock.state["weak-adapter-protection"] = false;
  Extension._mock.state["remember-user-profile"] = false;
  Extension._mock.handlers = [];

  PowerProfilesProxyMock._state.ActiveProfile = "balanced";
  PowerProfilesProxyMock._state.handlers = [];

  // Reset GNOME power settings
  SettingsMock._state["power-saver-profile-on-low-battery"] = true;
  SettingsMock._state.handlers = [];
});

afterEach(() => {
  // restore the spy created with spyOn
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("Enable & basic profile switching", () => {
  test("extension enabled successfully", async () => {
    expect(AutoPowerProfile).toBeDefined();

    const p = new AutoPowerProfile();
    expect(p.enable).toBeDefined();

    p.enable();
    await sleep(10);

    // Verify proxies are initialized
    expect(p._upowerDbus).toBeDefined();
    expect(p._powerProfilesDbus).toBeDefined();
  });

  test("starts in performance profile on AC according to settings", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      percentage: 5,
      warningLevel: DeviceLevel.NONE
    });

    const p = new AutoPowerProfile();

    p.enable();

    await sleep(10);

    expect(p._upowerDbus).toBeDefined();
    expect(p._powerProfilesDbus).toBeDefined();

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");
  });

  test("switch from balanced to power-saver when low-battery threshold reached", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 29,
      warningLevel: DeviceLevel.NONE
    });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 29,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 24,
      warningLevel: DeviceLevel.LOW
    });
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });

  test("switch from power-saver to performance when AC connected", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 24,
      warningLevel: DeviceLevel.LOW
    });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      percentage: 24,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");
  });

  test("switch to balanced after corresponding setting changed", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 29,
      warningLevel: DeviceLevel.NONE
    });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    UpowerProxyMock._state.update({
      warningLevel: DeviceLevel.LOW
    });
    await sleep(10);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });
});

describe("Lap mode (performance degraded)", () => {
  test("handles lap-mode when on performance while plugged in", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      percentage: 29,
      warningLevel: DeviceLevel.NONE
    });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    jest.useFakeTimers();

    PowerProfilesProxyMock._state.notifyPerformanceDegraded();
    jest.runAllTicks();
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    jest.advanceTimersByTime(10000);
    jest.useRealTimers();

    await sleep(10);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");
  });

  test("ignores lap-mode when on battery", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 33,
      warningLevel: DeviceLevel.NONE
    });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    p._powerProfilesDbus._proxy.ActiveProfile = "performance";
    await sleep(10);

    jest.useFakeTimers();

    PowerProfilesProxyMock._state.notifyPerformanceDegraded();
    jest.runAllTicks();

    await jest.advanceTimersByTimeAsync(10000);
    jest.useRealTimers();

    await sleep(10);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
  });
});

describe("Extension disable & cleanup", () => {
  test("extension disabled successfully and cleans up resources", async () => {
    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    // Verify proxies were created
    expect(p._upowerDbus).toBeDefined();
    expect(p._powerProfilesDbus).toBeDefined();
    expect(p._settings).toBeDefined();
    expect(p._perfAppTracker).toBeDefined();
    expect(UpowerProxyMock._state.handlers).toHaveLength(1);
    expect(LinePowerProxyMock._state.handlers).toHaveLength(1);

    p.disable();
    await sleep(10);

    // Verify proxies and settings were cleaned up
    expect(p._upowerDbus).toBeNull();
    expect(p._powerProfilesDbus).toBeNull();
    expect(p._settings).toBeNull();
    expect(p._perfAppTracker).toBeNull();
    expect(UpowerProxyMock._state.handlers).toHaveLength(0);
    expect(LinePowerProxyMock._state.handlers).toHaveLength(0);
  });
});

describe("Low-battery warning levels & battery default", () => {
  test("uses power-saver on CRITICAL warning level", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 10,
      warningLevel: DeviceLevel.CRITICAL
    });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });

  test("uses power-saver on ACTION warning level", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 5,
      warningLevel: DeviceLevel.ACTION
    });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });

  test("respects battery default setting when battery is not low", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ bat: "power-saver" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });
});

describe("User & external profile overrides", () => {
  test("user can manually override profile on AC", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 80,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.state.ac = "performance";

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Clear the requested profile to simulate user change
    p._requestedProfile = null;

    // Simulate user manually changing to balanced
    PowerProfilesProxyMock._state.ActiveProfile = "balanced";
    await sleep(10); // Give more time for async handlers

    // Profile should be changed
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
  });

  test("user can manually override profile on battery (not low)", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 60,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.state.bat = "balanced";

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    // Clear the requested profile to simulate user change
    p._requestedProfile = null;

    // Simulate user manually changing to power-saver
    PowerProfilesProxyMock._state.ActiveProfile = "power-saver";
    await sleep(10); // Give more time for async handlers

    // Profile should be changed
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });

  test("does not overwrite battery profile when external agent switches to performance during AC plug-in", async () => {
    // Reproduces the bug where _currentProfile stays null because switchProfile
    // returns early (profile already matches), leaving _requestedProfile stale.
    // A subsequent external profile change was then misclassified as user intent.

    // Start on battery, both profiles set to balanced, daemon already at balanced
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: false,
      percentage: 60,
      warningLevel: DeviceLevel.NONE
    });
    Extension._mock.update({ ac: "balanced", bat: "balanced" });
    PowerProfilesProxyMock._state.ActiveProfile = "balanced";
    Extension._mock.state["remember-user-profile"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    // Sanity: profile is balanced, _currentProfile must be settled (not null)
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
    expect(p._currentProfile).toBe("balanced");

    const settingsSpy = jest.spyOn(Extension._mock, "set_string");

    // Plug in AC
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 61,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    // Simulate an external agent (e.g. GNOME Quick Settings) switching to performance
    PowerProfilesProxyMock._state.ActiveProfile = "performance";
    await sleep(10);

    // The stored battery profile must NOT have been overwritten
    expect(Extension._mock.state.bat).toBe("balanced");
    // AC profile also must not have been overwritten
    expect(Extension._mock.state.ac).toBe("balanced");
  });

  test("does not update settings when user changes profile during low battery", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 15,
      warningLevel: DeviceLevel.LOW
    });

    const originalBatSetting = Extension._mock.state.bat;

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    // Simulate user manually trying to change profile during low battery
    const settingsSpy = jest.spyOn(Extension._mock, "set_string");
    PowerProfilesProxyMock._state.ActiveProfile = "balanced";
    await sleep(10);

    // Extension should NOT update the battery default setting
    expect(settingsSpy).not.toHaveBeenCalled();
    expect(Extension._mock.state.bat).toBe(originalBatSetting);
  });
});

describe("AC/battery & power-source detection", () => {
  test("switches to balanced profile when settings change from AC to battery", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      percentage: 80,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance", bat: "balanced" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Unplug the charger
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 80,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
  });

  test("handles device without battery", async () => {
    // Set fields directly (not via _state.update) because a battery-less device
    // reports state=UNKNOWN (0) and percentage=undefined, which the update()
    // helper cannot express.
    UpowerProxyMock._state.state = DeviceState.UNKNOWN;
    UpowerProxyMock._state.percentage = undefined;
    UpowerProxyMock._state.online = true;
    UpowerProxyMock._state.warningLevel = DeviceLevel.NONE;

    Extension._mock.state.ac = "performance";

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    // Should use AC default for desktop without battery
    // When battery state is UNKNOWN and percentage is undefined, onBattery = false
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");
  });

  test("uses Online property to detect AC power when battery present", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance", bat: "balanced" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    // Should be on AC (Online=true)
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Unplug - Online becomes false even though state might still be CHARGING momentarily
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: false,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    // Should switch to battery profile because Online=false
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
  });

  test("restores AC profile on disconnect/reconnect reported only by line power device", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 60,
      warningLevel: DeviceLevel.NONE
    });
    Extension._mock.update({ ac: "balanced", bat: "power-saver" });

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    LinePowerProxyMock._state.update({ online: false });
    await sleep(10);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    LinePowerProxyMock._state.update({ online: true });
    await sleep(10);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
    p.disable();
  });

  test("handles PENDING_DISCHARGE state correctly", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.PENDING_DISCHARGE,
      online: false,
      percentage: 80,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance", bat: "balanced" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    // PENDING_DISCHARGE should use battery profile
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
  });
});

describe("Settings changes & restore on disable", () => {
  test("switches profile when AC setting is changed", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      percentage: 80,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // User changes AC default to balanced
    Extension._mock.update({ ac: "balanced" });
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
  });

  test("switches profile when battery setting is changed", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 60,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ bat: "balanced" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    // User changes battery default to power-saver
    Extension._mock.update({ bat: "power-saver" });
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });

  test("restores to balanced profile on disable", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 80,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.state.ac = "performance";

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Save reference before disable
    const profileProxy = p._powerProfilesDbus._proxy;

    p.disable();
    await sleep(10);

    // Check on the saved reference since p._powerProfilesDbus._proxy is nulled
    expect(profileProxy.ActiveProfile).toBe("balanced");
  });
});

describe("Low-battery warning transitions", () => {
  test("transitions from LOW to CRITICAL warning level", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ bat: "balanced" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    // Battery gets low
    UpowerProxyMock._state.update({
      percentage: 15,
      warningLevel: DeviceLevel.LOW
    });
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    // Battery gets critical
    UpowerProxyMock._state.update({
      percentage: 8,
      warningLevel: DeviceLevel.CRITICAL
    });
    await sleep(10);

    // Should remain in power-saver
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });

  test("exits low battery mode when charged above threshold", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 15,
      warningLevel: DeviceLevel.LOW
    });

    Extension._mock.update({ bat: "balanced" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    // Connect charger and battery level increases
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      percentage: 25,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    // Should switch to AC profile
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Disconnect charger but battery is no longer low
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 25,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    // Should use battery default, not power-saver
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
  });
});

describe("GNOME low-battery setting", () => {
  test("respects GNOME low battery setting when disabled", async () => {
    // Disable GNOME's automatic low battery power-saver
    SettingsMock._state["power-saver-profile-on-low-battery"] = false;

    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 15,
      warningLevel: DeviceLevel.LOW
    });

    Extension._mock.update({ bat: "balanced" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    // Should use battery default instead of power-saver when GNOME setting is disabled
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    // Re-enable for other tests
    SettingsMock._state["power-saver-profile-on-low-battery"] = true;
  });

  test("reacts to GNOME low battery setting changes", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 15,
      warningLevel: DeviceLevel.LOW
    });

    Extension._mock.update({ bat: "balanced" });

    const p = new AutoPowerProfile();

    p.enable();
    await sleep(10);

    // Initially should use power-saver (GNOME setting is enabled by default)
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    // Disable GNOME's automatic low battery power-saver
    SettingsMock._state["power-saver-profile-on-low-battery"] = false;

    // Trigger settings change
    SettingsMock._state.handlers.forEach((handler) => handler());
    await sleep(10);

    // Should now use battery default
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    // Re-enable GNOME setting
    SettingsMock._state["power-saver-profile-on-low-battery"] = true;

    // Trigger settings change
    SettingsMock._state.handlers.forEach((handler) => handler());
    await sleep(10);

    // Should go back to power-saver
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });
});

describe("Async Initialization & Race Conditions", () => {
  test("proxies are initialized asynchronously before profile switching", async () => {
    const p = new AutoPowerProfile();

    p.enable();

    // Check that wrapper objects are created but proxies not yet initialized
    expect(p._upowerDbus).toBeDefined();
    expect(p._powerProfilesDbus).toBeDefined();
    expect(p._upowerDbus._proxy).toBeNull();
    expect(p._powerProfilesDbus._proxy).toBeNull();

    // Wait for async initialization
    await sleep(10);

    // Proxies should now be initialized
    expect(p._upowerDbus._proxy).toBeDefined();
    expect(p._powerProfilesDbus._proxy).toBeDefined();
  });

  test("no race condition errors when extension enables", async () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();
    const consoleDebugSpy = jest.spyOn(console, "debug").mockImplementation();

    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 80,
      warningLevel: DeviceLevel.NONE
    });

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    // Should NOT have any race condition errors
    const raceConditionError = consoleErrorSpy.mock.calls.find((call) =>
      call[0]?.includes("proxy not initialized")
    );

    expect(raceConditionError).toBeUndefined();
    expect(p._powerProfilesDbus._proxy).toBeDefined();
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    consoleErrorSpy.mockRestore();
    consoleDebugSpy.mockRestore();
  });

  test("settings change during initialization waits for proxies", async () => {
    const consoleDebugSpy = jest.spyOn(console, "debug").mockImplementation();

    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 80
    });

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    // Change settings after initialization
    Extension._mock.update({ ac: "balanced" });
    await sleep(10);

    // Should work without errors
    const debugCalls = consoleDebugSpy.mock.calls.filter((call) =>
      call[0]?.includes("proxy not initialized")
    );

    expect(debugCalls.length).toBe(0);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    consoleDebugSpy.mockRestore();
  });

  test("power state changes during initialization waits for proxies", async () => {
    const consoleDebugSpy = jest.spyOn(console, "debug").mockImplementation();

    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 50
    });

    const p = new AutoPowerProfile();
    p.enable();

    // Change power state immediately
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      percentage: 50
    });

    await sleep(10);

    const debugCalls = consoleDebugSpy.mock.calls.filter((call) =>
      call[0]?.includes("proxy not initialized")
    );

    expect(debugCalls.length).toBe(0);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    consoleDebugSpy.mockRestore();
  });

  test("rapid settings changes are handled correctly", async () => {
    const consoleDebugSpy = jest.spyOn(console, "debug").mockImplementation();

    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    // Rapid settings changes on battery
    for (let i = 0; i < 5; i++) {
      Extension._mock.state.bat = i % 2 === 0 ? "performance" : "balanced";
      p._onSettingsChange();
    }

    await sleep(10);

    const debugCalls = consoleDebugSpy.mock.calls.filter((call) =>
      call[0]?.includes("proxy not initialized")
    );

    expect(debugCalls.length).toBe(0);
    // Final iteration (i=4, even) sets bat to "performance"
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    consoleDebugSpy.mockRestore();
  });
});

describe("Weak AC Adapter Protection", () => {
  test("feature off by default: Online=true with DISCHARGING keeps AC profile", async () => {
    // Simulate the Lenovo Yoga scenario: adapter connected but battery drains under load
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 31,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });
    // Feature is off (default false)

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    // Without the feature, Online=true means AC profile is used even while discharging
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");
    expect(p._weakAdapterModeActive).toBe(false);
  });

  test("no false-positive on adapter connect: brief DISCHARGING with no energy drain is ignored", async () => {
    // Start on battery
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: false,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance", bat: "balanced" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    // Plug in adapter: Online=true but State still briefly DISCHARGING with zero
    // energy drain (transitional firmware state before settling to CHARGING/PENDING_CHARGE)
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE,
      energyRate: 0
    });
    await sleep(10);

    // energyRate=0 → weakAdapterSuspected=false → no confirmation is scheduled
    expect(p._weakAdapterDebounceTimerId).toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);
    // onBattery=false with AC online → switches to AC profile
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");
  });

  test("feature on: sustained DISCHARGING activates power-saver after the confirmation window", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    jest.useFakeTimers();

    // Suspicion starts a single confirmation timer — no immediate activation
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 49,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });

    expect(p._weakAdapterDebounceTimerId).not.toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Further events must not shorten the confirmation window
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 48,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });

    await jest.advanceTimersByTimeAsync(
      (p._weakAdapterDebounceSeconds - 1) * 1000
    );
    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Window elapsed with the condition still present → activates
    await jest.advanceTimersByTimeAsync(1000);
    expect(p._weakAdapterModeActive).toBe(true);
    expect(p._weakAdapterDebounceTimerId).toBeNull();
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    p.disable();
    jest.useRealTimers();
  });

  test("pending confirmation is cancelled when adapter charges normally before the window elapses", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: false,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    jest.useFakeTimers();

    // Suspicion starts the confirmation timer
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });

    expect(p._weakAdapterDebounceTimerId).not.toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);

    // Battery transitions to CHARGING — condition clears, timer is cancelled
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    expect(p._weakAdapterDebounceTimerId).toBeNull();

    // Past the original deadline the mode must still not be active
    await jest.advanceTimersByTimeAsync(p._weakAdapterDebounceSeconds * 1000);

    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    p.disable();
    jest.useRealTimers();
  });

  test("condition clearing restarts a full confirmation window", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    jest.useFakeTimers();

    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });
    expect(p._weakAdapterDebounceTimerId).not.toBeNull();

    // Spend part of the first window, then clear the condition
    await jest.advanceTimersByTimeAsync(20000);
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });
    expect(p._weakAdapterDebounceTimerId).toBeNull();

    // Suspicion returns — a brand new full window starts
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 49,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });
    expect(p._weakAdapterDebounceTimerId).not.toBeNull();

    // 20s from the second suspicion is not enough (first window already spent 20s)
    await jest.advanceTimersByTimeAsync(20000);
    expect(p._weakAdapterModeActive).toBe(false);

    await jest.advanceTimersByTimeAsync(10000);
    expect(p._weakAdapterModeActive).toBe(true);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    p.disable();
    jest.useRealTimers();
  });

  test("disable cancels a pending confirmation window", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    jest.useFakeTimers();

    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });
    expect(p._weakAdapterDebounceTimerId).not.toBeNull();

    p.disable();
    expect(p._weakAdapterDebounceTimerId).toBeNull();

    await jest.advanceTimersByTimeAsync(p._weakAdapterDebounceSeconds * 1000);
    expect(p._weakAdapterModeActive).toBe(false);

    jest.useRealTimers();
  });

  test("startup with a suspected weak adapter starts a full confirmation window", async () => {
    // Extension enabled while the adapter is already too weak to charge.
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    // Startup may start the window, but it must not count as a completed event
    expect(p._weakAdapterDebounceTimerId).not.toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // A battery update does not shorten the window started at startup
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 49,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });
    await sleep(10);

    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    p.disable();
    expect(p._weakAdapterDebounceTimerId).toBeNull();
  });

  // Helper: put extension directly into weak adapter mode without going through debounce
  async function activateWeakAdapterMode(p) {
    p._weakAdapterModeActive = true;
    p._currentProfile = null;
    p._currentPowerState = {};
    p._checkProfile();
    await sleep(10);
  }

  test("weak adapter mode persists when battery starts charging again (no oscillation)", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 30,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    await activateWeakAdapterMode(p);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    // Power Saver reduced load enough that the adapter can now charge the battery
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 31,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    // Mode must stay active to prevent oscillation — only clears on unplug
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
    expect(p._weakAdapterModeActive).toBe(true);
  });

  test("weak adapter mode clears when AC is unplugged", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 30,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance", bat: "balanced" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    await activateWeakAdapterMode(p);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
    expect(p._weakAdapterModeActive).toBe(true);

    // User unplugs adapter
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: false,
      percentage: 29,
      warningLevel: DeviceLevel.NONE
    });
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");
    expect(p._weakAdapterModeActive).toBe(false);
  });

  test("does not update AC settings when user changes profile during weak adapter mode", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 30,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const originalAcSetting = Extension._mock.state.ac;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    await activateWeakAdapterMode(p);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    // Simulate user manually changing profile during weak adapter mode
    const settingsSpy = jest.spyOn(Extension._mock, "set_string");
    p._requestedProfile = null;
    PowerProfilesProxyMock._state.ActiveProfile = "balanced";
    await sleep(10);

    // Extension must NOT update the AC default setting
    expect(settingsSpy).not.toHaveBeenCalled();
    expect(Extension._mock.state.ac).toBe(originalAcSetting);
  });

  test("performance app override is blocked while in weak adapter mode", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 30,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({
      ac: "performance",
      "performance-apps-ac": "performance"
    });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    await activateWeakAdapterMode(p);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
    expect(p._weakAdapterModeActive).toBe(true);

    // Even with a performance app active, weak adapter mode must keep power-saver.
    // Perf app changes call _checkProfile directly (not _onSettingsChange).
    jest.spyOn(p._perfAppTracker, "hasActiveApps", "get").mockReturnValue(true);
    p._checkProfile();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");
  });

  test("transitional DISCHARGING with energyRate=0 does not activate weak adapter mode", async () => {
    // Scenario: AC plugged in at charge threshold — battery briefly shows DISCHARGING
    // but energy-rate stays at 0 (firmware just hasn't settled to PENDING_CHARGE yet).
    // energyRate=0 → weakAdapterSuspected=false → debounce never starts, nothing activates.
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 79,
      warningLevel: DeviceLevel.NONE,
      energyRate: 0
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    // Transitional DISCHARGING: AC online but energyRate is 0 (no real drain)
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 79,
      warningLevel: DeviceLevel.NONE,
      energyRate: 0
    });
    await sleep(10);

    // No confirmation timer — energyRate=0 means weakAdapterSuspected=false
    expect(p._weakAdapterDebounceTimerId).toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");
  });

  test("line power plug-in event with stale battery discharge is not counted", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: false,
      percentage: 50,
      warningLevel: DeviceLevel.NONE,
      energyRate: 8
    });

    Extension._mock.update({ ac: "performance", bat: "balanced" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    // Battery device still reports DISCHARGING with drain until it refreshes
    LinePowerProxyMock._state.update({ online: true });
    await sleep(10);

    expect(p._weakAdapterDebounceTimerId).toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");
  });

  test("genuine weak adapter with sustained energyRate>0 activates after the confirmation window", async () => {
    // Scenario: underpowered adapter — battery drains continuously despite AC being online.
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE,
      energyRate: 0
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    jest.useFakeTimers();

    // Suspicion starts a single confirmation window
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 49,
      warningLevel: DeviceLevel.NONE,
      energyRate: 8
    });

    expect(p._weakAdapterDebounceTimerId).not.toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Duplicate battery events do not shorten the window
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 48,
      warningLevel: DeviceLevel.NONE,
      energyRate: 8
    });
    await jest.advanceTimersByTimeAsync(
      (p._weakAdapterDebounceSeconds - 1) * 1000
    );
    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    // Window elapsed with sustained discharge → activates
    await jest.advanceTimersByTimeAsync(1000);
    expect(p._weakAdapterModeActive).toBe(true);
    expect(p._weakAdapterDebounceTimerId).toBeNull();
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    p.disable();
    jest.useRealTimers();
  });

  test("plugging in a weak adapter: stale line-power event ignored, battery events confirm after the window", async () => {
    // Start on battery, discharging.
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: false,
      percentage: 50,
      warningLevel: DeviceLevel.NONE,
      energyRate: 8
    });

    Extension._mock.update({ ac: "performance", bat: "balanced" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("balanced");

    // Plug in the weak adapter: the line-power device fires first while the
    // battery device still reports the stale discharge. This event must
    // re-evaluate the profile (switch to AC) but must NOT start the
    // weak-adapter confirmation window.
    LinePowerProxyMock._state.update({ online: true });
    await sleep(10);

    expect(p._weakAdapterDebounceTimerId).toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    jest.useFakeTimers();

    // The battery device now reports the genuine sustained discharge.
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 49,
      warningLevel: DeviceLevel.NONE,
      energyRate: 8
    });

    const timerId = p._weakAdapterDebounceTimerId;
    expect(timerId).not.toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);

    // A further battery event must not restart or shorten the window.
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 48,
      warningLevel: DeviceLevel.NONE,
      energyRate: 8
    });
    expect(p._weakAdapterDebounceTimerId).toBe(timerId);

    await jest.advanceTimersByTimeAsync(
      (p._weakAdapterDebounceSeconds - 1) * 1000
    );
    expect(p._weakAdapterModeActive).toBe(false);

    await jest.advanceTimersByTimeAsync(1000);
    expect(p._weakAdapterModeActive).toBe(true);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    p.disable();
    jest.useRealTimers();
  });

  test("charging threshold: single DISCHARGING event does not activate when PENDING_CHARGE clears the window", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 79,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance", bat: "balanced" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    jest.useFakeTimers();

    // Battery briefly shows DISCHARGING at threshold — confirmation window starts
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 80,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });

    expect(p._weakAdapterDebounceTimerId).not.toBeNull();
    expect(p._weakAdapterModeActive).toBe(false);

    // Battery settles to PENDING_CHARGE — condition clears and the window is cancelled
    UpowerProxyMock._state.update({
      state: DeviceState.PENDING_CHARGE,
      online: true,
      percentage: 80,
      warningLevel: DeviceLevel.NONE
    });

    expect(p._weakAdapterDebounceTimerId).toBeNull();

    await jest.advanceTimersByTimeAsync(p._weakAdapterDebounceSeconds * 1000);

    expect(p._weakAdapterModeActive).toBe(false);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("performance");

    p.disable();
    jest.useRealTimers();
  });

  test("no confirmation timer is scheduled after weak adapter mode is active", async () => {
    UpowerProxyMock._state.update({
      state: DeviceState.CHARGING,
      online: true,
      percentage: 50,
      warningLevel: DeviceLevel.NONE
    });

    Extension._mock.update({ ac: "performance" });
    Extension._mock.state["weak-adapter-protection"] = true;

    const p = new AutoPowerProfile();
    p.enable();
    await sleep(10);

    await activateWeakAdapterMode(p);
    expect(p._weakAdapterModeActive).toBe(true);
    expect(p._weakAdapterDebounceTimerId).toBeNull();
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    // Further suspected events must not schedule another confirmation window
    UpowerProxyMock._state.update({
      state: DeviceState.DISCHARGING,
      online: true,
      percentage: 47,
      warningLevel: DeviceLevel.NONE,
      energyRate: 5
    });
    await sleep(10);

    expect(p._weakAdapterDebounceTimerId).toBeNull();
    expect(p._weakAdapterModeActive).toBe(true);
    expect(p._powerProfilesDbus._proxy.ActiveProfile).toBe("power-saver");

    p.disable();
  });
});

describe("Error Handling & Defensive Programming", () => {
  test("switchProfile has defensive guards when proxy undefined", () => {
    const consoleDebugSpy = jest.spyOn(console, "debug").mockImplementation();

    const dbus = new PowerProfilesDbus();

    dbus.switchProfile("performance");

    expect(consoleDebugSpy).toHaveBeenCalledWith(
      expect.stringContaining("proxy not initialized")
    );

    consoleDebugSpy.mockRestore();
  });

  test("distinguishes proxy not ready from profile not available", () => {
    const consoleDebugSpy = jest.spyOn(console, "debug").mockImplementation();
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

    // Scenario 1: Proxy undefined (should be debug message)
    const dbus1 = new PowerProfilesDbus();
    dbus1.switchProfile("performance");

    const debugMessage = consoleDebugSpy.mock.calls[0]?.[0];
    expect(debugMessage).toContain("proxy not initialized");

    // Scenario 2: Proxy ready but profile genuinely missing (should be error)
    const dbus2 = new PowerProfilesDbus();
    dbus2._proxy = new PowerProfilesProxyMock(null, null, null, () => {});
    dbus2.switchProfile("nonexistent-profile");

    const errorMessage = consoleErrorSpy.mock.calls[0]?.[0];
    expect(errorMessage).toBeDefined();
    expect(errorMessage).toContain("not in available profiles");

    consoleDebugSpy.mockRestore();
    consoleErrorSpy.mockRestore();
  });

  test("error message includes list of available profiles", () => {
    const consoleErrorSpy = jest.spyOn(console, "error").mockImplementation();

    const dbus = new PowerProfilesDbus();
    dbus._proxy = new PowerProfilesProxyMock(null, null, null, () => {});

    dbus.switchProfile("invalid-profile");

    const errorMessage = consoleErrorSpy.mock.calls[0]?.[0];

    expect(errorMessage).toBeDefined();
    expect(errorMessage).toContain("invalid-profile");
    expect(errorMessage).toContain("performance");
    expect(errorMessage).toContain("balanced");
    expect(errorMessage).toContain("power-saver");

    consoleErrorSpy.mockRestore();
  });

  test("handles missing Profiles property gracefully", () => {
    const consoleWarnSpy = jest.spyOn(console, "warn").mockImplementation();

    const dbus = new PowerProfilesDbus();

    // Proxy exists but Profiles is undefined (DBus communication issue)
    dbus._proxy = { Profiles: undefined, ActiveProfile: "balanced" };
    dbus.switchProfile("performance");

    const warnMessage = consoleWarnSpy.mock.calls[0]?.[0];
    expect(warnMessage).toBeDefined();
    expect(warnMessage).toContain("daemon not responding properly");

    consoleWarnSpy.mockRestore();
  });
});
