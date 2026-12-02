# Content Currency

[![Verify](https://github.com/tomlecerf-beep/content-currency/actions/workflows/verify.yml/badge.svg?branch=main)](https://github.com/tomlecerf-beep/content-currency/actions/workflows/verify.yml)

**Find the pages and tools to review when an external source changes.**

Content Currency is a self-hosted source monitor for website publishers and documentation maintainers. Register a source once and link it to the guides, calculators or datasets that depend on it. When the selected content changes, a private report shows the affected assets so an editor can check whether they need updating.

**[v0.1.0 technical preview](https://github.com/tomlecerf-beep/content-currency/releases/tag/v0.1.0).** The offline demo runs without a Cloudflare account. Scheduled collection is disabled by default. See the [verification record](VERIFICATION.md) for hosted checks and open items.

## Run the offline demo

Open a checkout in a terminal with Node.js 22.13 or newer and run:

```sh
npm run demo
```

```text
Published website (synthetic): { guide: 'Daily fee: $100', calculator: 'Seven-day cost: $700' }
Check 1: BASELINE_UNASSESSED
Check 2: UNCHANGED
Check 3: CONTENT_CHANGED
One changed source; affected assets: [ 'guide:fees', 'tool:budget' ]
```

The guide and calculator stay on their published values until an editor verifies the new source and updates both outputs. The full demo shows that review step.

The demo uses synthetic data and runs offline. Run `npm test` for the regression suite or `npm run check` for both.

## How it works

```mermaid
flowchart TD
    A["External HTML, JSON or PDF"] --> B["Worker fingerprints selected evidence"]
    B --> C["D1 stores check history"]
    C --> R["Authenticated report"]
    M["Source-to-asset mappings"] --> R
    R --> E["Editorial review"]
```

## Worked example: a new fee schedule at the same URL

A retirement-living operator replaces the fee schedule PDF at its usual address. The link still opens, but Content Currency compares the file hash with the last successful check. It flags the change and lists the profile, cost guide or calculator registered against that source.

The editor checks the new schedule’s effective date, what the fee includes and which residents it applies to. They then decide which published figures need changing and keep the earlier schedule as dated evidence where relevant. [Beyond the Brochure’s evidence and corrections method](https://beyondthebrochure.com.au/method) explains how those source dates and corrections are recorded.

## What the monitor checks

- HTTPS HTML pages by selected region and links, JSON endpoints by selected value, and PDFs by file hash.
- Changes in extracted content separately from changes in the raw response. Failed requests preserve the last successful evidence.
- One source mapped to several assets. The authenticated JSON report groups the mappings by source and offers a bounded per-source history.
- Scheduled checks with limits on source count, origin, response size and redirects, and conservative publisher access checks.

Treat each change as a prompt for editorial review. Check what the source says, confirm whether it applies to your content, then test and publish any corrections through your normal website workflow.

## Run your own Cloudflare instance

The starter uses one Cloudflare Worker and a D1 database. Its report requires a bearer token. Deploy with collection off, then validate a scheduled run against a controlled test source before enrolling real sources.

Use your own Cloudflare account. Consult [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/) and [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/) before deploying. Account-wide usage, storage and plan requirements apply. Do not assume this is always free.

The included example is a Wrangler configuration for operators who choose Wrangler. Install a reviewed, pinned Wrangler version from Cloudflare's official instructions (or configure the equivalent using your preferred supported Cloudflare deployment tooling). Do not use anyone else's account or database identifiers.

1. Create a **new** D1 database in your own account. Copy `wrangler.toml.example` to `wrangler.toml` and replace the placeholder database ID. Keep `COLLECTION_ENABLED` false and leave Cron disabled. Do not commit your local config or secrets.
2. Run `wrangler d1 migrations apply content-currency --local` for a local preview. Set a fresh, randomly generated `REPORT_TOKEN` of at least 32 characters in an ignored `.dev.vars` file. Run `wrangler dev` and check that `/report` returns HTTP 401 anonymously and an empty report with the token. For a hosted instance, apply the migration with `--remote`, deploy with collection disabled, and set a different token with `wrangler secret put REPORT_TOKEN`. Repeat the same two report checks on the hosted URL.
3. Enrol only sources you are authorised to monitor in `src/sources.mjs`. This file is empty by default. Keep real source and asset mappings in a private deployment repository. Start with a single source and verify the selected content, robots result, redirects, and evidence hashes against the original source. For a local scheduled smoke test use `wrangler dev --test-scheduled` and the local scheduled test endpoint documented by Cloudflare; use only a controlled test publisher that permits retrieval.
4. With just your controlled test source enabled, set `COLLECTION_ENABLED = "true"`, enable the commented Cron section, and redeploy. Confirm the first scheduled check appears in the report with the expected observation before enrolling real sources. Disable collection if access restrictions, unexpected usage or failures appear. Each invocation attempts at most four sources. Redirects and robots checks can add HTTP requests.

### Source configuration

A source can serve many pages or tools. Stable asset IDs are useful when pages move. Use your own real, permitted URLs; these example domains are illustrative and disabled.

```js
export default [{
  id: 'fee-schedule',
  url: 'https://publisher.example.org/fees.json',
  type: 'json',
  pointer: '/fees/daily',
  enabled: false,
  risk: 'high',
  intervalDays: 7,
  maxBytes: 1000000,
  assets: [
    {id: 'guide:fees', url: 'https://site.example.org/fees/'},
    {id: 'tool:budget', url: 'https://site.example.org/budget/'}
  ]
}];
```

For HTML, use `type: 'html'`, a precise CSS `selector` (default `main`) and optional `expectedTerms` that establish the intended content is present. For PDFs use `type: 'pdf'`; a changed hash warrants a document review, not an inferred change in meaning. `type: 'json'` supports JSON Pointer; it detects changes to the selected value. Avoid sensitive or authenticated URLs, and never use personal, medical, financial or customer records as source data.

### Read the results

Use the bearer token in a private client, not in a URL or browser bookmark. `/report` groups the current registered sources and their mappings, with exact totals and their last review event. `/history?source=fee-schedule` returns the newest 100 observations for that source. For example, assuming the token and origin are already set privately in your shell:

```sh
printf 'header = "Authorization: Bearer %s"\n' "$REPORT_TOKEN" |
  curl --fail --silent --show-error --config - "$MONITOR_ORIGIN/report"
```

| Result | Interpretation |
| --- | --- |
| `BASELINE_UNASSESSED` | First valid observation; not a factual approval |
| `UNCHANGED` | Same fingerprints and destination as the last good observation |
| `RAW_CHANGED_RELEVANT_STABLE` | Raw response changed, extracted evidence did not |
| `CONTENT_CHANGED` / `DOCUMENT_CHANGED` | Review the relevant source or document |
| `RECIPE_CHANGED_REVALIDATE` | Source identity or extraction recipe changed; review again |
| `REDIRECT_CHANGED` | Destination changed; confirm source identity |
| `HTTP_*`, `ROBOTS_*`, `*_REVIEW`, other failures | Evidence unavailable or incomplete; never a verified factual change |

A historical review signal is not an open/closed workflow. Keep editorial dispositions in your normal issue tracker. Compare exact authoritative content, applicability and all affected outputs before editing. Do not renew an editorial review date because a check was successful.

## Scope and provenance

The starter is adapted from a private reference-monitoring system used across four websites. In one weekly cycle, that system read more than 460 published pages and mapped approximately 1,450 distinct source URLs, including blocked, delegated and intentionally skipped references. Those figures describe the private system's operating workload.

The public starter uses manual source enrolment, synthetic examples and an authenticated JSON report. Its scope is observation and review. Website discovery, editorial decisions and publishing sit outside that workflow. The JSON report is designed for small installations. Review the due queue and storage as your register grows. With the example 15-minute schedule, the theoretical ceiling is 384 source attempts per day and 96 per origin. Observation history persists until the operator applies a retention policy. Review publisher terms and access restrictions before enrolling a source.

See [security](SECURITY.md) and [release verification](VERIFICATION.md). Contributions that improve reliability, privacy, bounded processing or reproducible deployment are welcome.

### Editorial use cases

The private monitoring system that informed this starter supports editorial review across four sites:

- [Beyond the Brochure’s evidence and corrections method](https://beyondthebrochure.com.au/method) explains how we record retirement-living fee schedules and corrections.
- [Property Explained’s methodology](https://propertyexplained.com.au/methodology/) explains how we review changes to planning documents used in guides and tools.
- [Services Explained’s editorial policy](https://servicesexplained.com/editorial-policy/) explains how changes to regulator guidance prompt a review.
- [Peninsula Today’s local guides](https://peninsulatoday.com.au/guides) explain how we check changes to venue hours and admission prices before updating a guide.

## Licence

MIT (see [LICENSE](LICENSE)). External publisher content remains subject to its own rights and terms. This software grants no permission to collect, retain or republish third-party content.
