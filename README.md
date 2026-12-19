# Avatcado for Make

<img src="https://www.avatcado.com/logo-512.png" width="64" height="64" alt="" />

[![CI](https://github.com/avatcado/avatcado-make/actions/workflows/ci.yml/badge.svg)](https://github.com/avatcado/avatcado-make/actions/workflows/ci.yml)
[![License](https://img.shields.io/badge/license-MIT-2F6440)](LICENSE)

Check VAT, GST and EORI registrations, look up VAT rates, submit asynchronous checks and inspect webhook deliveries in [Make](https://www.make.com/). The connector uses Make's native JSON and IML sections. You need one Avatcado API key. The 15 modules include 14 dedicated operations and a restricted **Make an API call** module.

This repository contains the sources for a **private Make app**. Its definitions and scenario examples have been tested offline. Installation in a Make organization, hosted scenario runs, submission and directory approval are still pending.

## Start with a test registration

1. Follow [Private installation](docs/installation.md) to create the app in a development organization. The package contains the app sections and sample blueprints.
2. In [Avatcado API Keys](https://www.avatcado.com/dashboard/keys), create a test key. Add an **Avatcado** connection in Make and paste it into the password field. The connector checks the key through a read-only rates request.
3. Import [checkout.json](scenarios/checkout.json), select your test connection and choose **Run once**. For `DE111111111`, confirm that `outcome` is `valid` and `simulated` is `true`.
4. Replace it with `DE000000000` to see `invalid`. With `DE999999999` the lookup fails with an unavailable registry. Keep the decision open on an outage. [Test mode](https://docs.avatcado.com/test-mode) uses synthetic results.

The examples contain no connection IDs. Before scheduling a scenario, check its connection, mapped values, error handlers and data retention settings. A live API key can use quota, alter the account receiver or deliver a real event.

## Build the app offline

Use Node.js 24 or 26, npm and Python 3. Install the locked build tools once. The check and packaging commands run without accounts or internet access. The final command runs a synthetic HTTP rehearsal on loopback and writes a new directory.

```sh
npm ci --ignore-scripts --no-audit --no-fund
npm run check
npm run verify:package -- --loopback --out ./candidate
```

Open `dist/` to inspect the generated Make sections. The tested ZIP in `candidate/` contains those same files. [Installation](docs/installation.md) maps each file to the Make editor. The build neither uploads nor activates anything.

## Modules

| Module | Inputs and outputs |
| --- | --- |
| Validate a VAT or GST number | Use the country prefix. Read `valid`, `outcome`, company details when available and registry metadata. |
| Validate an EORI number | Check EU or UK customs registration separately from VAT. |
| Bulk validate VAT or GST numbers (advanced) | Map up to 50 numbers. One output bundle per entry preserves input order and duplicates. Keep **Limit** at 50 to see every result. |
| Submit a VAT or GST number | Queue a lookup and save `job_id` to associate the callback with your business record. |
| Bulk submit VAT or GST numbers (advanced) | Queue up to 1,000 numbers. Save `batch_id`, inspect `accepted` and pair `rejected_numbers` with `rejected_codes` by position. |
| Get VAT rates for a country | Enter a two-letter code such as `NL`. Read standard and additional rates. |
| List VAT rates | Emit one bundle per country up to **Limit**. |
| Get a webhook | Read the receiver host, creation time and enabled state. |
| Create or update a webhook | Replace the account's only receiver. Omitting **Enabled** enables delivery. |
| Delete a webhook | Remove the receiver for the entire account. |
| Send a webhook test | Deliver a signed test event to the configured endpoint. |
| List webhook deliveries | Filter attempts by status. Set **Limit** for total output and **Page size** for requests of up to 50 records. |
| Get a webhook delivery | Use a delivery ID to inspect one attempt and its HTTP status. |
| Replay a webhook delivery | Send the recorded event to the current receiver. Check for duplicate effects first. |
| Make an API call | Use a relative validation or rates path, query fields and optional POST JSON. The origin and authentication are fixed. |

The custom call supports `/v1/validate`, `/v1/validate/batch`, `/v1/validate/async`, `/v1/validate/async/batch`, `/v1/eori/validate`, `/v1/rates` and `/v1/rates/NL` or another two-letter country. It returns `body.data` and selected metadata including test mode and cache status. Treat this data as private and use the dedicated modules for registration decisions. Webhook operations use dedicated modules that omit the signing secret, full URL, headers and recorded request and response bodies.

## Design the next step

For a fresh positive decision in production, require all three conditions on the returned bundle. Check that `simulated` is exactly `false`, `outcome` is `valid` and `source_status` is `live`. Match the registration number to the record you submitted. Keep simulated results and missing flags out of business decisions.

| Result | Suggested handling |
| --- | --- |
| `valid` or `invalid` | A positive or negative answer, including simulated results. Company details can be missing even for a valid number. |
| `review` | Check `source_status`, `stale` and `cached`. The response was stale or came from a fallback, degraded or unfamiliar source. |
| `error` in a bulk result | Inspect `code` for that number. Other entries still have their own decisions. |
| `accepted`, `partial` or `rejected` | Reconcile the accepted jobs with signed events. A fully rejected batch has no batch ID. |
| `delivered` or `delivery_failed` | Test and replay report the receiver's outcome separately from the Avatcado response. |

For a single lookup, format errors use HTTP 422 and registry failures use a separate error route. **Request ID** is an optional correlation field. Use an opaque value without personal information. It cannot prevent duplicate work. Leave cache and fallback unset for the API defaults. A requester VAT number normally requests a fresh consultation.

**Protect writes.** The app disables redirects and has no repeat loop. A rate-limit error distinguishes a short burst from an exhausted allowance. Make uses a fixed error type for each HTTP status, so both 429 cases stop for explicit handling. Check the [error handling guide](docs/scenarios.md) before enabling retries or storing incomplete executions. A timeout does not establish whether an asynchronous submission or delivery reached its destination.

## Importable scenarios

| Blueprint | What it demonstrates |
| --- | --- |
| [Checkout](scenarios/checkout.json) | A single VAT decision |
| [Customs](scenarios/customs.json) | A verified EORI registration feeds its country code into a rates lookup |
| [Review a batch](scenarios/review-batch.json) | Positive, negative, failed and duplicate entries in one request |
| [Delivery history](scenarios/delivery-history.json) | A status filter and cursor pagination with a single item per page |
| [VAT rates](scenarios/rates.json) | A separate route returning one country per bundle |
| [Custom call](scenarios/custom-call.json) | A fixed-origin request for Netherlands rates |
| [Correct input](scenarios/correct-input.json) | A deliberate 422 error using a synthetic number |

For asynchronous results, see [Receive signed events](docs/webhooks.md). The optional Node.js verifier runs on a trusted receiver with access to the original request bytes. A scenario can consume verified, minimized work from your queue.

## Project

Maintained by [Remco de Jongh](https://www.avatcado.com). See the [API documentation](https://docs.avatcado.com), [contribution guide](CONTRIBUTING.md), [security policy](SECURITY.md), [changelog](CHANGELOG.md) and [MIT license](LICENSE).
