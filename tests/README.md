# Testing

Tests and formatter check are enforced on pull requests.

The following command can be run locally if you want to check your changes before commit.

```
docker run -it --rm --name auto-power-profile -w /app/tests -v "$PWD/..":/app:Z node:22 bash -c "yarn install --non-interactive --frozen-lockfile && yarn test && yarn fmtcheck .."
```

Or, with Node.js 22 and Yarn 1 installed:

```
yarn install --non-interactive --frozen-lockfile
yarn test
yarn fmtcheck ..
```
