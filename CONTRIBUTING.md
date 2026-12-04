# Contributing

Thanks for taking the time to help improve Auto Power Profile! Bug reports,
fixes, tests and translations are all welcome — from a one-line typo fix to a
new feature.

## Reporting bugs

Please use the [issue templates](.github/ISSUE_TEMPLATE/). For problems with
profile switching, include:

- your distribution and GNOME Shell version,
- the extension version from [metadata.json](metadata.json),
- whether the power stack is running: `powerprofilesctl get` (or
  `systemctl status power-profiles-daemon`),
- the output of `upower -d`, especially when the bug involves AC detection,
  battery level or weak adapters.

## Development setup

The extension supports GNOME Shell 45-51 (see the `shell-version` list in
[metadata.json](metadata.json)).

| Task                 | Requires                                                              |
| -------------------- | --------------------------------------------------------------------- |
| Pack, install, run   | `gnome-extensions`, `glib-compile-schemas`, a GNOME Shell 45+ session |
| Update translations  | `xgettext`, `msgmerge`, `msginit` (gettext)                           |
| Tests and formatting | Node.js 22 and Yarn                                                   |

Install from source and enable the extension:

```bash
make install   # compiles schemas, packs and installs the extension
make enable
```

`make build` only produces `auto-power-profile@dmy3k.github.io.shell-extension.zip`
if you want to inspect the package contents.

`gnome-extensions install` only takes effect in the next shell process: log out
and back in on Wayland, or press <kbd>Alt</kbd>+<kbd>F2</kbd>, type `r` and
press <kbd>Enter</kbd> on X11. Runtime behavior and the preferences window can
only be tested in a real session (or a VM/nested session); use

```bash
journalctl -f -o cat /usr/bin/gnome-shell
```

to follow extension log output.

If you changed the GSettings schema, recompile it before restarting the shell:

```bash
glib-compile-schemas schemas/
```

## Making changes

- Keep pull requests focused on one concern.
- Formatting is enforced in CI by Prettier (config in `.prettierrc.json`).
  Prefer format-on-save in your IDE. [.vscode/](.vscode/) already points at the Prettier extension.
- Respect [GNOME Shell Extensions Guidelines](https://gjs.guide/extensions/review-guidelines/review-guidelines.html#general-guidelines) when making changes to codebase

## Tests

The unit suite needs no GNOME session, so it can also run in a container. See [tests/README.md](tests/README.md) for details.

Tests are enforced on pull requests by the [Tests workflow](.github/workflows/tests.yml).

```bash
make test                      # installs dependencies on first run, then Jest
cd tests && yarn fmtcheck ..   # same formatting check as CI
```

Add or update a test in [tests/extension.spec.js](tests/extension.spec.js) for
every behavior change or bug fix. `gi://` and `resource://` modules are mocked
under `tests/__mocks__/`; anything without a specific mock resolves to
`tests/__mocks__/EmptyModule.js`. When your change imports a new module, add a
mock in the matching `gi/` or `resource/` directory and extend the mock with the
state and helpers the test needs. Prefer asserting observable behavior (profile
switches, notifications, timer behavior) over internal fields.

## Translations

This extension uses gettext with the `org.gnome.shell.extensions.auto-power-profile`
domain; user-facing strings live in `extension.js`, `prefs.js` and `ui/general.ui`.

1. Regenerate the template and merge it into every catalog:

   ```bash
   make update-translations
   ```

   This runs `xgettext` to update `po/auto-power-profile.pot` and `msgmerge`
   for each `po/*.po`. Do not edit the `.pot` by hand.

2. Translate the relevant `po/<language>.po` file, for example with
   [Poedit](https://poedit.net/). Keep existing translations intact, and only
   remove `fuzzy` flags for entries you actually reviewed. Preserve
   placeholders (`%s`, `%d`) exactly.

3. For a new language, create the catalog first and then translate it:

   ```bash
   msginit --locale=<ll> --input=po/auto-power-profile.pot --output-file=po/<ll>.po
   ```

   No registration is needed elsewhere: `gnome-extensions pack --podir=po`
   picks up every `.po` file, and `.mo` files are generated during packing (they
   are not committed).

Commit the updated `.po` (and `.pot` when strings changed) together with the
code change.

## Pull requests

- Describe what changed and why, and link the related issue if there is one.
- Include a screenshot or gif for UI or preferences changes.
- Note the GNOME Shell version and power stack (`power-profiles-daemon` or
  `tuned-ppd`) you tested with.
- Make sure `make test` and the formatting check pass - CI runs both on every
  pull request.
