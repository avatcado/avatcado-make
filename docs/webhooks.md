# Receive signed events

Avatcado delivers asynchronous results to one configured HTTPS receiver per account. **Create or update a webhook** and **Delete a webhook** affect every integration sharing that account. Coordinate changes in advance.

The Make connector manages outgoing Avatcado API requests. It does not automatically register an instant trigger. [Make's webhook context](https://developers.make.com/custom-apps-documentation/app-components/webhooks) documents a body and headers without a guarantee of byte-for-byte access to the original signed request. Verify the raw request on your own trusted receiver before handing work to a scenario.

## Verify original bytes

The distribution includes [a standalone Node.js verifier](../receiver/verify.cjs) for a trusted server running Node.js 24 or later. It has no package dependencies. The credential belongs on that server. In the example, `rawBody` is the original Buffer collected before any JSON parser. Use `request.headersDistinct` from Node's incoming HTTP request to retain duplicate headers.

```js
const { verifyEvent } = require('./receiver/verify.cjs')

function authenticate(request, rawBody, signingSecret) {
  const event = verifyEvent(rawBody, request.headersDistinct, signingSecret)
  if (event.event === 'test') return { test: true }
  // Look up the submitted record using the signed job key on this server.
  return { eventKey: event.eventKey, event: event.event }
}
```

Read the secret from the [webhook configuration](https://www.avatcado.com/dashboard/webhooks) and store it in a trusted server-side secret store. Choose the account independently of incoming request fields. Enforce a body size limit while collecting bytes. Reject malformed or unauthenticated input with a generic client error and avoid logging the body.

The verifier checks HMAC-SHA256 over the original timestamp, a dot and the exact binary payload. It rejects ambiguous signature fields, duplicate JSON members, changed bytes, malformed UTF-8, unknown events and timestamps more than five minutes away. Keep clocks synchronized. Do not parse and reserialize JSON before verification.

The verified event retains known registration fields and error codes. It omits free-form failure messages and extra fields. Treat any returned company details as private. Check the original number and accepted count against your stored submission. The batch summary counts accepted jobs only. A successful lookup can return `valid: false`. Older batch entries may lack cache or source metadata. Keep these, stale results and unfamiliar sources in review.

## Deduplicate before dispatch

| Event | Signed correlation field |
| --- | --- |
| `validation.completed`, `validation.failed` | `meta.request_id` matches the submitted `job_id` |
| `batch.completed` | `data.batch_id` matches the submitted `batch_id` |
| `test` | No business key. Acknowledge without dispatch. |

Store a unique pair of account ID and `eventKey` in the same durable transaction that queues work. A timestamp check alone permits duplicates inside the window. Later replay attempts can have a new signature for the same job. The delivery ID header is outside the signed body.

Acknowledge accepted or previously queued events after durable storage. Return a failure if storage fails. Route a minimal projection through an authenticated queue or private integration into Make. Omit signatures, headers, raw bodies and unnecessary identifiers. The helper verifies an event and extracts the job key. Your receiver owns persistence, authorization and delivery to the scenario.

See [Avatcado webhooks](https://docs.avatcado.com/webhooks) for payloads and retry behavior.
