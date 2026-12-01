# Changelog

## v0.1.0 — technical preview

Content Currency flags changes in HTML, JSON and PDF sources and shows which guides, calculators or datasets an editor should review. It preserves the last good evidence after failed retrievals and exposes an authenticated report and per-source history.

Try the offline demo with `npm run demo` on Node.js 22.13 or newer. The source register starts empty and scheduled collection starts disabled.

The local suite and targeted checks on a disposable Cloudflare Worker and D1 database passed. Live Cron delivery and direct outbound HTTPS collection remain unverified. See [release verification](VERIFICATION.md) for the tested scope.
