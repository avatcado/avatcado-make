# Security

Report vulnerabilities privately through [GitHub security advisories](https://github.com/avatcado/avatcado-make/security/advisories/new). Include affected versions, impact and a minimal synthetic example. Until the first release, identify the affected candidate revision. Security fixes target the latest supported release line.

Use the connection's password field for the Avatcado key. Store signing secrets only on the trusted receiver. Rotate credentials if exposed. Restrict connection sharing and who can edit scenarios, access logs, replay deliveries and change the account receiver.

Validation outputs include private registration data. Check Make's history and retention settings. Confidential execution, restricted access and sanitized logs are complementary. Never export real credentials, job IDs, webhook payloads or customer records for troubleshooting.

Keep the API origin fixed, prohibit redirects and review the relative path rules when adding an operation. Never use an inbound user's value for the account webhook URL. Submissions and delivery replays can create duplicate work. Verify [original signed bytes and durable job keys](docs/webhooks.md) before dispatching downstream work.
