# Scenario design and review

Use only synthetic identifiers in development. Keep scheduling off. Check the actual connection and field mappings after importing a [blueprint](../scenarios). The examples request confidential execution and disable storage of incomplete executions. Confirm the settings in Make. Host settings, permissions and retention vary.

## Route decisions and errors

A single check returns a business outcome on a successful lookup. The example blueprints use a test connection and simulated answers. Before connecting business steps, require `simulated` to equal `false` and compare the returned identifier with your record. A fresh positive result also requires `outcome` equal to `valid` and `source_status` equal to `live`. Add separate routes for `invalid` and `review`. Keep an error handler for HTTP or connection errors.

For bulk checks, use uppercase canonical identifiers without spaces, punctuation or local suffixes. A normalized answer that does not match an input exactly goes to `review`. Keep **Limit** at 50. Match numbers and reconcile repeated entries with your original list before acting. The connector checks the total and membership of positive and negative answers. It cannot prove the mapping of duplicate records. Route `error` separately for failed checks.

| Signal | Suggested response |
| --- | --- |
| 400 | Check request fields and whether the receiver is configured and enabled. |
| 401 | Reconnect using the intended API key. |
| 403 | Check the account plan, key permissions and test mode restrictions. |
| 404 | Check the country, delivery ID or existence of a receiver for the account. |
| 422 | Correct the country prefix or number format before resubmitting. |
| 429 | Slow down after a burst. If the allowance is exhausted, review the account before retrying. |
| 5xx on a lookup | Defer the decision. For temporary failures Make may retry a read during error recovery. |
| 5xx on a submission or delivery | Check the account and recent deliveries before resubmitting. |
| Timeout or interrupted connection | Treat the result of a write as unknown. Do not retry the whole scenario blindly. |

The connector uses fixed receiver and delivery endpoints. **Test** and **Replay** can report `delivery_failed` even on HTTP 200. This means the receiver did not confirm delivery. Look at its status code before deciding whether to replay.

## Verify the private app

First run the [checkout](../scenarios/checkout.json), [customs](../scenarios/customs.json), [rates](../scenarios/rates.json), [custom call](../scenarios/custom-call.json) and [input error](../scenarios/correct-input.json) scenarios using a test key. The customs route forwards only a positive registration to its rate lookup. The input example intentionally fails. Check the error does not include the submitted value.

Use an eligible isolated account for plan-dependent modules. Test keys return synthetic validation data and may reject asynchronous or account operations. Do not use a customer account or a shared receiver.

| Coverage | Controlled run |
| --- | --- |
| Bulk validation | Run [Review a batch](../scenarios/review-batch.json) and confirm the positive, negative, failed and duplicate entries. |
| Create or update and Get | Use one bundle and an approved HTTPS test receiver. Disable delivery during setup. Read back the host and enabled state. |
| Test | With the receiver ready and enabled, send one test and check its signature server-side. |
| List and Get delivery | Use [Delivery history](../scenarios/delivery-history.json) with multiple synthetic records and page size 1. Inspect at least two pages. Use a single returned ID in a separate Get module. |
| Replay | Confirm receiver-side duplicate protection. Replay only the recorded synthetic test, once. |
| Submit one and Bulk submit | Save the returned job IDs. Confirm signed events arrive for accepted checks. Test rejected entries separately. |
| Delete | Remove only the isolated test configuration after all queued work finishes. Verify that Get now reports 404. |

Keep list and search modules at the end of their own routes. Each output bundle can run all following steps, which is especially risky before a delivery or account change.

## Review evidence

Make requires recent hosted scenario history for every module and a separate intentional API error. The local examples do not create review evidence. Arrange reviewer access according to your organization's security policy. Use only synthetic records and review the logs for sensitive content before sharing them.

The app owner should confirm directory availability, rights to the service branding, the author and vendor relationship, company and support contacts, categories and subcategories, API documentation, homepage and the rights and compliance declarations. Prepare the required company logo separately from the module icon if needed.

Make's **Review (New)** flow includes **Publish app**, **Prepare for review** and **Submit for review**. Publishing for invitation access, submitting for review and gaining an approved public listing are distinct steps. Obtain authorization before changing visibility or submitting anything.

See [review prerequisites](https://developers.make.com/custom-apps-documentation/app-review/prerequisites), [requesting review](https://developers.make.com/custom-apps-documentation/app-review/request-app-review) and [maintaining an approved app](https://developers.make.com/custom-apps-documentation/app-review/approved-app).
