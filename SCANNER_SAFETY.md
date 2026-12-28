# SENTINEL — Scanner Safety & SSRF Prevention Policy

SENTINEL is a **passive, bounded monitoring and observation tool** — never an exploitation, brute-force, or active penetration testing utility.

## Mandatory Pre-Scan Authorization Gate
1. A website registered in SENTINEL starts in `verificationStatus = PENDING`, `scopeApproved = false`, `monitoringEnabled = false`.
2. Ownership MUST be proven via a cryptographically random DNS TXT record (`_sentinel-verify.<domain>` = `sentinel-verify=<token>`).
3. An authorized administrator MUST explicitly approve the permitted monitoring scope before recurring checks enter the BullMQ scheduler.
4. Attempting to enable monitoring or trigger scans on an unverified website fails with `403 DOMAIN_UNVERIFIED`.

## SSRF & Egress Safeguards (`apps/api/src/lib/ssrfGuard.ts` + `httpClient.ts`)
- **Schemes:** Only `http:` and `https:` permitted.
- **Credentials:** Embedded `user:pass@host` URLs rejected.
- **Ports:** Strictly `80` and `443` only.
- **Blocked Hostnames:** `localhost`, `*.localhost`, `*.local`, `*.internal`, `metadata.google.internal`, `metadata.goog`, `instance-data`.
- **Blocked IP Ranges (IPv4 & IPv6 + IPv4-mapped IPv6 `::ffff:*`):** Loopback, RFC1918 private, link-local / cloud metadata (`169.254.0.0/16`), CGNAT (`100.64.0.0/10`), multicast, unspecified (`0.0.0.0/8`, `::`), reserved, unique-local (`fc00::/7`).
- **DNS Rebinding Protection:** All A/AAAA records are resolved and validated before connecting; the validated IP is **pinned** directly to the HTTP socket `lookup` function.
- **Redirect Re-validation:** Every `3xx` hop re-runs full DNS, IP, port, scheme, and registered-domain allowlist validation.
- **First-Party Script Hashing Only:** To avoid unbounded third-party egress, integrity scans only download and hash first-party scripts hosted on the verified domain; external scripts are inventoried by URL/metadata.
- **Resource Limits:** 10s default HTTP timeout, max 5 redirects, max 5 MB response body, max 5 pages per scan, per-domain rate throttling, Playwright route abort on metadata/`file://` URLs.
- **Kill Switch:** Setting `SCANNER_KILL_SWITCH=true` immediately halts all outbound scanning across API and workers (`503 SCANNER_KILL_SWITCH`).

## Prohibited Activities
SENTINEL strictly prohibits brute-force attacks, credential testing, exploit execution, form submission, automatic website modification, or automatic remediation.

## Probe Limitations & Outage Confirmation
Single probe failures can stem from transient routing issues. SENTINEL executes a confirmation probe before declaring `DOWN` and records `probeLocation` on every scan. Multi-region cloud probing is recommended prior to contractual SLA enforcement.

## Development Local Demo Target Exception
`SCANNER_ALLOW_LOCAL_DEMO_TARGET=true` allows scanning **only** the exact `SCANNER_DEMO_TARGET_HOST` (`127.0.0.1:4100`) when `NODE_ENV !== 'production'`. In production, startup aborts if this flag is enabled.
