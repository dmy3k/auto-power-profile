# Testing and linting

Run locally

```bash
yarn install --non-interactive --frozen-lockfile
yarn test
yarn fmtcheck ..
```

Alternatively, use included `.devcontainer/` setup with vscode to run tests in isolation from host os. Upon first use, `jest` extension for vscode will be suggested. This help with managing tests via UI.
