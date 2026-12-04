# Auto Power Profile

[![Tests](https://github.com/dmy3k/auto-power-profile/actions/workflows/tests.yml/badge.svg?branch=main)](https://github.com/dmy3k/auto-power-profile/actions/workflows/tests.yml)

GNOME Shell extension to automatically switch between power profiles based on power supply status and battery level.

The extension addresses long-standing issues in `gnome-settings-daemon`
[#715](https://gitlab.gnome.org/GNOME/gnome-settings-daemon/-/issues/715), [#810](https://gitlab.gnome.org/GNOME/gnome-settings-daemon/-/issues/810).

## Settings

![Settings window](.github/img/settings.png)

## Installation

### Dependencies

This extension depends on [`power-profiles-daemon`](https://gitlab.freedesktop.org/upower/power-profiles-daemon). Fedora 40 and later replaced it with `tuned` and `tuned-ppd` providing compatible interfaces.

It requires GNOME Shell 45-51; the exact list is in [metadata.json](metadata.json).

### From GNOME Extensions store

This extension can be found in the [store](https://extensions.gnome.org/extension/6583/auto-power-profile/).

[<img src=".github/img/store.png" height="100" alt="Get it on GNOME Extensions">](https://extensions.gnome.org/extension/6583/auto-power-profile/)

### From source

Building and installing from a git clone is mainly useful for testing and
development. Prerequisites, commands and how to restart GNOME Shell are in
[CONTRIBUTING.md](CONTRIBUTING.md#development-setup).

## Contributing

Contributions are welcome, and bug reports count just as much as
code. Open an issue through the [issue templates](.github/ISSUE_TEMPLATE/) when
something is broken; [CONTRIBUTING.md](CONTRIBUTING.md) covers the development
setup and pull request guidelines, with translation instructions in the
[translation workflow](CONTRIBUTING.md#translations).

## Credits

To the authors of [`power-profile-switcher`](https://github.com/eliapasquali/power-profile-switcher), as current project was based on it.
