import GLib from "gi://GLib";
import {
  Extension,
  gettext as _
} from "resource:///org/gnome/shell/extensions/extension.js";

import { Notifier } from "./lib/notifier.js";
import { CustomSettings } from "./lib/customSettings.js";
import { UpowerDbus } from "./lib/upowerDbus.js";
import { PowerProfilesDbus } from "./lib/powerProfilesDbus.js";
import { PerformanceAppTracker } from "./lib/performanceAppTracker.js";

export default class AutoPowerProfile extends Extension {
  _settings;
  _upowerDbus;
  _powerProfilesDbus;
  _perfAppTracker;
  _settingsChangedId;

  // Used to distinguish between user and extension-initiated changes
  _currentPowerState = {};
  _currentProfile;
  _requestedProfile;

  // Time-based confirmation: weak-adapter mode activates only after the suspicion
  // condition has persisted continuously for _weakAdapterDebounceSeconds.
  // The pending timer is cancelled when the condition clears; once activated,
  // _weakAdapterModeActive stays latched until AC unplug.
  _weakAdapterDebounceTimerId = null;
  _weakAdapterDebounceSeconds = 30;
  _weakAdapterModeActive = false;

  _perfDebounceTimerId;
  _perfDebounceTimeout = 10;

  _notifier;

  constructor(metadata) {
    super(metadata);
  }

  enable() {
    const settings = this.getSettings(
      "org.gnome.shell.extensions.auto-power-profile"
    );
    this._settings = new CustomSettings(settings);
    this._settingsChangedId = this._settings.connect(this._onSettingsChange);

    this._perfAppTracker = new PerformanceAppTracker();
    this._perfAppTracker.initialize(() => this._checkProfile());

    this._notifier = new Notifier(this, this._settings);

    this._initDBusServices()
      .then(() => {
        this._validateDrivers();
        this._onSettingsChange();
      })
      .catch((err) => {
        console.error("Failed to initialize power management proxies:", err);
        this._notifier?.notify(
          _("Error connecting to power management services")
        );
      });
  }

  async _initDBusServices() {
    this._upowerDbus = new UpowerDbus();
    this._powerProfilesDbus = new PowerProfilesDbus();

    await Promise.all([
      this._upowerDbus.initialize(),
      this._powerProfilesDbus.initialize()
    ]);

    this._upowerDbus.connectSignal("g-properties-changed", () =>
      this._checkProfile()
    );
    this._upowerDbus.connectLinePowerSignal("g-properties-changed", () =>
      this._checkProfile(false)
    );
    this._powerProfilesDbus.connectSignal(
      "g-properties-changed",
      this._onProfileChange
    );
  }

  disable() {
    // "unlock-dialog" session mode is used to preserve power profile set by user
    // prolonging battery runtime in some scenarios:
    // https://github.com/dmy3k/auto-power-profile/issues/48

    if (this._notifier) {
      this._notifier.destroy();
      this._notifier = null;
    }

    if (this._powerProfilesDbus) {
      this._powerProfilesDbus.switchProfile("balanced");
      this._powerProfilesDbus.destroy();
      this._powerProfilesDbus = null;
    }

    if (this._perfDebounceTimerId) {
      GLib.Source.remove(this._perfDebounceTimerId);
      this._perfDebounceTimerId = null;
    }

    this._clearCurrentPowerState();

    if (this._settingsChangedId) {
      this.settings?.disconnect(this._settingsChangedId);
      this._settingsChangedId = null;
    }

    if (this._settings) {
      this._settings.destroy();
      this._settings = null;
    }

    if (this._upowerDbus) {
      this._upowerDbus.destroy();
      this._upowerDbus = null;
    }

    if (this._perfAppTracker) {
      this._perfAppTracker.destroy();
      this._perfAppTracker = null;
    }
  }

  _onUserProfileChange = (profile, { lowBattery, onBattery, onAC }) => {
    // Don't remember user changes if the feature is disabled
    if (!this._settings.rememberUserProfile) {
      return;
    }

    // Only update defaults for basic profiles, not when performance apps are active.
    // Don't update if we're in low battery or weak adapter mode (power-saver is forced).
    if (
      lowBattery ||
      this._weakAdapterModeActive ||
      this._perfAppTracker?.hasActiveApps
    ) {
      return;
    }

    // Update the appropriate default based on current power state
    if (onAC && this._settings.acProfile !== profile) {
      this._settings.acProfile = profile;
      this._notifier?.notify(
        _(
          `Power profile '%s' will now be used by default when connected to AC power`
        ).format(profile),
        { isTransient: true }
      );
    } else if (onBattery && this._settings.batteryProfile !== profile) {
      this._settings.batteryProfile = profile;
      this._notifier?.notify(
        _(
          `Power profile '%s' will now be used by default when running on battery`
        ).format(profile),
        { isTransient: true }
      );
    }
  };

  _onProfileChange = (p, properties) => {
    if (!this._powerProfilesDbus) {
      return;
    }
    const payload = properties?.deep_unpack();
    const rawPowerState = this._upowerDbus?.getPowerState();
    if (!rawPowerState) {
      return;
    }
    const powerState = this._getConfiguredPowerState(rawPowerState);

    if (!powerState) {
      return;
    }

    if (payload?.ActiveProfile) {
      if (this._perfDebounceTimerId) {
        GLib.Source.remove(this._perfDebounceTimerId);
        this._perfDebounceTimerId = null;
      }
      if (!payload?.PerformanceDegraded) {
        this._currentProfile = this._powerProfilesDbus.activeProfile;
        this._currentPowerState = powerState;

        if (this._currentProfile === this._requestedProfile) {
          // This was our requested change - mark as complete
          this._requestedProfile = null;
        } else {
          // This appears to be a user-initiated change
          this._onUserProfileChange(this._currentProfile, powerState);
          this._requestedProfile = null;
        }
      }
    }

    if (powerState.onAC && payload?.PerformanceDegraded) {
      try {
        const reason = payload?.PerformanceDegraded?.unpack();

        if (reason === "lap-detected") {
          // the computer is sitting on the user's lap
          // has false triggers when device sits stationary on a bit shaky stand/arm
          // try to re-apply performance profile
          if (this._perfDebounceTimerId) {
            GLib.Source.remove(this._perfDebounceTimerId);
          }
          this._perfDebounceTimerId = GLib.timeout_add_seconds(
            GLib.PRIORITY_DEFAULT,
            this._perfDebounceTimeout,
            () => {
              this._clearCurrentPowerState();
              this._checkProfile();
              this._perfDebounceTimerId = null;
              return GLib.SOURCE_REMOVE;
            }
          );
        } else if (reason) {
          // the computer is close to overheating ("high-operating-temperature")
          // and other values potentially might be added in newer versions of dbus interface
          console.log(
            `ActiveProfile: ${this._powerProfilesDbus.activeProfile}, PerformanceDegraded: ${reason}`
          );
        }
      } catch (e) {
        console.error(e);
      }
    }
  };

  _onSettingsChange = () => {
    this._clearCurrentPowerState();
    this._perfAppTracker?.setPerformanceApps(this._settings.performanceApps);
    this._checkProfile();
  };

  /**
   * Determine the configured profile based on power state and performance apps
   * @returns {Object} Extended power state with configured profile
   */
  _getConfiguredPowerState(powerState) {
    if (!this._powerProfilesDbus) {
      return null;
    }

    const perfAppsActive = this._perfAppTracker?.hasActiveApps ?? false;
    let configuredProfile = "balanced";

    const gnomeLowBatteryEnabled =
      this._settings?.powerSaverOnLowBatteryEnabled ?? true;

    // Determine configured profile based on power state
    if (powerState.onBattery === false) {
      configuredProfile = this._settings.acProfile;
    } else if (powerState.lowBattery && gnomeLowBatteryEnabled) {
      configuredProfile = "power-saver";
    } else if (powerState.onBattery && !powerState.lowBattery) {
      configuredProfile = this._settings.batteryProfile;
    } else if (powerState.lowBattery && !gnomeLowBatteryEnabled) {
      configuredProfile = this._settings.batteryProfile;
    }

    // Override with performance app settings if performance apps are active
    if (perfAppsActive && powerState.onBattery) {
      configuredProfile = this._settings.performanceAppsBatteryMode;
    } else if (perfAppsActive && !powerState.onBattery) {
      configuredProfile = this._settings.performanceAppsACMode;
    }

    // Weak adapter override: highest priority — forces power-saver regardless
    // of performance apps since the goal is to reduce load enough to charge
    if (this._weakAdapterModeActive) {
      configuredProfile = "power-saver";
    }

    return {
      ...powerState,
      perfApps: perfAppsActive,
      weakAdapterMode: this._weakAdapterModeActive,
      configuredProfile
    };
  }

  _updateWeakAdapterState(powerState, allowWeakAdapterDebounce) {
    if (!this._settings?.weakAdapterProtectionEnabled) {
      this._resetWeakAdapterState();
      return;
    }

    if (powerState.onBattery) {
      this._resetWeakAdapterState();
      return;
    }

    if (!powerState.weakAdapterSuspected) {
      // Condition cleared — drop a pending confirmation but keep the active
      // latch until AC unplug to avoid oscillating profiles.
      this._cancelWeakAdapterDebounce();
      return;
    }

    if (this._weakAdapterModeActive) {
      this._cancelWeakAdapterDebounce();
      return;
    }

    if (allowWeakAdapterDebounce && this._weakAdapterDebounceTimerId === null) {
      this._weakAdapterDebounceTimerId = GLib.timeout_add_seconds(
        GLib.PRIORITY_DEFAULT,
        this._weakAdapterDebounceSeconds,
        () => {
          this._weakAdapterDebounceTimerId = null;
          this._confirmWeakAdapterMode();
          return GLib.SOURCE_REMOVE;
        }
      );
    }
  }

  /**
   * Activate weak-adapter mode only if the suspicion condition is still present
   * when the full confirmation window has elapsed.
   */
  _confirmWeakAdapterMode() {
    const powerState = this._upowerDbus?.getPowerState();

    if (
      !powerState ||
      !this._settings?.weakAdapterProtectionEnabled ||
      powerState.onBattery ||
      !powerState.weakAdapterSuspected ||
      this._weakAdapterModeActive
    ) {
      return;
    }

    this._weakAdapterModeActive = true;
    this._notifier?.notify(
      _(
        "Low power adapter detected. Switched to Power Saver — charging will resume in a few seconds"
      ),
      { isTransient: true }
    );

    // Apply the override without scheduling another confirmation window.
    this._checkProfile(false);
  }

  _cancelWeakAdapterDebounce() {
    if (this._weakAdapterDebounceTimerId !== null) {
      GLib.Source.remove(this._weakAdapterDebounceTimerId);
      this._weakAdapterDebounceTimerId = null;
    }
  }

  _resetWeakAdapterState() {
    this._cancelWeakAdapterDebounce();
    this._weakAdapterModeActive = false;
  }

  _clearCurrentPowerState() {
    this._currentProfile = null;
    this._requestedProfile = null;
    this._currentPowerState = {};
    this._resetWeakAdapterState();
  }

  _checkProfile = (allowWeakAdapterDebounce = true) => {
    const rawPowerState = this._upowerDbus?.getPowerState();
    if (!rawPowerState) {
      return;
    }
    this._updateWeakAdapterState(rawPowerState, allowWeakAdapterDebounce);
    const newState = this._getConfiguredPowerState(rawPowerState);

    if (!newState || !this._powerProfilesDbus) {
      return;
    }

    const hasPowerConditionChanged =
      this._currentPowerState.onBattery !== newState.onBattery ||
      this._currentPowerState.lowBattery !== newState.lowBattery ||
      this._currentPowerState.perfApps !== newState.perfApps ||
      this._currentPowerState.weakAdapterMode !== newState.weakAdapterMode;

    if (
      hasPowerConditionChanged &&
      this._currentProfile === newState.configuredProfile
    ) {
      // handling edge case where user-initiated profile matches target
      this._currentPowerState = newState;
    } else if (hasPowerConditionChanged || !this._currentProfile) {
      const targetProfile = newState.configuredProfile;
      if (this._powerProfilesDbus.activeProfile === targetProfile) {
        // Profile already correct — settle state directly without a pending DBus
        // round-trip so _requestedProfile is never left stale
        this._currentProfile = targetProfile;
        this._currentPowerState = newState;
      } else {
        this._requestedProfile = targetProfile;
        this._powerProfilesDbus.switchProfile(targetProfile);
      }
    }
  };

  _validateDrivers() {
    const { active, hasDrivers } = this._powerProfilesDbus.validateDrivers();

    if (!active) {
      this._notifier.notify(
        _(
          "Power profile management is not available - this extension will have no effect on your system"
        )
      );
    } else if (!hasDrivers) {
      this._notifier.notify(
        _(
          "Power profile switching may not work properly on this device - energy savings will be limited. Your system may need updates to enable full functionality"
        ),
        {
          uri: "https://upower.pages.freedesktop.org/power-profiles-daemon/power-profiles-daemon-Platform-Profile-Drivers.html"
        }
      );
    }
  }
}
