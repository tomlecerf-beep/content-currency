# v0.1.0 verification

The release uses an empty source register and ships with collection and Cron disabled.

| Check | Result |
| --- | --- |
| Local test suite | All 20 tests passed using Node.js, local SQLite and synthetic responses. |
| Offline demo | The expected baseline, unchanged and changed results passed. A single changed source identified both its guide and calculator as review targets. |
| Hosted report and history | Anonymous and invalid-token requests returned HTTP 401. Valid reads returned JSON with `Cache-Control: no-store`. Authenticated non-GET methods were rejected. Checks covered an empty and a populated source register. |
| Hosted HTML extraction | Cloudflare HTMLRewriter distinguished changes within the selected content or its links from raw changes outside the selected region. |
| Hosted collection safeguards | Controlled publisher fixtures exercised robots and redirect rules, the response size limit and preservation of the last good evidence. The fixture used a Cloudflare service binding. The overlap, origin cap and timeout checks used synthetic fetch adapters. |
| Hosted D1 transaction | Forcing the second statement in a write batch to fail preserved both the prior observation history and source state. The monitor released its lease. |
| Data exposure | Checked responses for credentials and checked D1 and sampled invocation logs for a synthetic source-body marker. The token and marker were absent from the inspected reports and logs. |

Hosted tests used temporary Cloudflare Workers and a dedicated D1 database with synthetic data. The test resources were deleted. The verification covers a single-operator technical preview. An independent security audit, live Cron delivery and direct outbound HTTPS checks remain open.

Before monitoring real sources, verify a scheduled run in your own deployment with a controlled HTTPS source and check the result in the authenticated report.
