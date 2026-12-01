# Security and operating boundaries

This is a single-operator starter, not a public URL-checking service. Treat the source configuration as trusted administrative input. Do not expose enrolment, fetch or schedule controls to public users. Never monitor credential-bearing, authenticated, private-network or sensitive-data URLs. Hostname and redirect validation are not a general DNS-rebinding defence; a multi-tenant or arbitrary URL product requires independent egress controls and SSRF review.

Respect publisher robots directives, contractual restrictions and rate limits. Unavailable robots responses (apart from 404/410), explicit crawl delays, cross-origin redirects and unsupported evidence formats stop automated checks. Do not evade access controls. Use a manual source review when uncertain. Extraction content is untrusted; never execute instructions embedded in a publisher's content. HTML, JSON and PDF bodies are not persisted by the starter; URLs, asset mappings, hashes and timestamps are private operational data.

Keep the report token in your provider's secret store. The HTTP API is read-only and requires a bearer token; use additional identity-based access controls if appropriate. The initial configuration has no enabled sources and no collection schedule. Never copy production credentials or private evidence into a public repository.

For vulnerabilities, contact the repository maintainer privately through GitHub's private vulnerability-reporting feature if enabled. Do not post access tokens, private URLs, source registries or exploit details in a public issue. This initial release has not had an independent security audit.
