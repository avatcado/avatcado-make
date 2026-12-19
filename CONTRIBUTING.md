# Contributing to Avatcado for Make

Start with a failing test that uses synthetic values. Include the relevant versions and steps to reproduce. Keep actual credentials, account names, business identifiers, webhook payloads, exported customer blueprints and raw execution logs out of public issues and pull requests. Follow the [security policy](SECURITY.md) for private reports.

## Build and test

Use Node.js 24 or 26 and Python 3. No Python packages are needed.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run verify:package -- --loopback --out ./candidate
```

The last command expects a new output directory. It packs twice, compares the ZIPs, extracts a clean copy, checks the exact file list and reruns the tests against those files. The optional loopback check starts an ephemeral IPv4 listener with a synthetic connection and accepts only the 53 expected requests before returning the signed events. Build tools and test data stay outside the distribution.

- Change the form definitions in `src/fields.mjs`, common connection and error handling in `src/common.mjs` and operations in `src/modules.mjs`.
- `npm run build` regenerates `dist/`. Edit source files and rebuild. Run `npm test` for the fast suite.
- `npm run format` applies formatting. Review changes in the generated native JSON, IML, labels and output samples before submitting.
- The reviewed API fixture is versioned. An API change needs corresponding contract evidence and regression tests.
- `npm run verify:sdk` checks how the official Make TypeScript SDK serializes the private app, protected connection, logo and sections. Its transport is a local in-memory fixture.
- `scripts/consumer.cjs` interprets only the IML expressions used in this package, using explicit operators and functions. It never evaluates IML as JavaScript. Keep the offline adapter small. Verify changes in Make before release.

## Optional schema check

Save the public [Make SDK Apps OpenAPI reference](https://developers.make.com/api-documentation/api-reference/sdk-apps.md) as Markdown, then run the command below using the downloaded path.

```sh
npm run verify:schema -- /path/to/sdk-apps.md
```

This validates the app base, connection and every module's communication against the documented Set App Base schema. Make's official field library separately checks the parameter values in the contract tests. These checks cover request construction and section serialization locally. Only Make's hosted engine can establish full runtime compatibility.

## Release boundaries

Public CI has read-only repository access. It exports a digest-named source ZIP from Node 24. A release must have protected evidence for its exact revision and package digest. Keep publishing credentials and live account testing outside public jobs. Complete the [private scenario and review checklist](docs/scenarios.md) before requesting a directory listing. Keep the source project private on npm. No npm package is required to run the Make app.
