---
name: api-security
description: Secure HTTP and RPC APIs with transport encryption, schema validation, rate limiting, CORS allowlists and CSRF protection. Use when building or changing API endpoints, webhooks, or cross-origin access.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-04, SC-06, SC-12, SC-13, SC-16"
  activation-keywords: "api, endpoint, rest, graphql, webhook, cors, csrf, rate limit, throttle, openapi, rpc, websocket"
  activation-paths: "**/api/**, **/routes/**, **/controllers/**, **/webhooks/**, **/openapi*, **/cors*"
  activation-dependencies: "express, fastify, koa, cors, helmet, express-rate-limit, rate-limiter-flexible, laravel/framework, flask, fastapi, django-cors-headers, apollo-server, graphql"
  permissions: "read"
---

# API Security

APIs are the main attack surface of most applications. This skill makes the agent design endpoints that require encrypted transport, validate every payload on the server, resist abuse through rate limits, restrict browser cross-origin access to an explicit allowlist, and defend cookie-authenticated state changes against CSRF.

## When this skill activates

Activate when a task adds or modifies HTTP routes, GraphQL or RPC handlers, WebSocket endpoints, webhook receivers, CORS configuration, API gateway or reverse proxy config, or API client code that talks to remote services. Also activate for rate limiting, throttling and CSRF discussions.

## Instructions

1. Inventory endpoints (method, path, auth requirement, input schema, output schema). Keep an OpenAPI or equivalent contract in sync.
2. Require HTTPS for all public hosts and redirect HTTP; never disable certificate verification in outbound clients (`rejectUnauthorized: false`, `verify=False`, `CURLOPT_SSL_VERIFYPEER=0`). Controls: SC-04.
3. Validate every request on the server with a strict schema (types, lengths, enums, unknown-field rejection) and enforce body size limits. Controls: SC-06.
4. Return only the fields clients need (explicit response DTOs); avoid leaking internal IDs, stack traces, or other users' data.
5. Rate limit by account and by IP, with stricter limits on authentication, reset, signup, search and expensive operations; keep counters server-side; return 429 with `Retry-After`. Do not trust spoofable headers (`X-Forwarded-For`) unless set by your own proxy. Controls: SC-12.
6. Bound resource use: pagination caps, GraphQL depth and complexity limits, request timeouts, upload size caps, and concurrency limits for costly jobs.
7. CORS: use an explicit origin allowlist; never reflect arbitrary `Origin`; never combine wildcard origin with credentials; restrict methods and headers. Controls: SC-13.
8. CSRF: for cookie-authenticated state-changing requests, require an anti-CSRF token or double-submit cookie plus `SameSite`, and check `Origin`/`Referer`. Token-in-header APIs (bearer) are not CSRF-prone but must not also accept cookies. Document each exemption (for example signed webhooks). Controls: SC-16.
9. Webhooks: verify an HMAC signature over the raw body with a constant-time comparison, check timestamp tolerance, and make handlers idempotent.
10. Apply authorization to every endpoint (see authorization-security) and avoid verbose errors.

Technology notes:

- PHP/Laravel: Form Requests, `throttle:` middleware and `RateLimiter::for`, `VerifyCsrfToken` with an audited `$except`, `config/cors.php` allowlist.
- JS/TS/React/Node: zod/Effect Schema at the edge, `helmet`, `express-rate-limit` backed by a shared store, `cors({ origin: [...] , credentials: true })` with a fixed list.
- WordPress/WooCommerce: REST routes need `permission_callback` and `args` validation; nonces for admin-ajax actions.
- Python: pydantic request models, `slowapi` or gateway limits, `CORS_ALLOWED_ORIGINS` explicit list.
- Shopify: verify `X-Shopify-Hmac-Sha256` on webhooks and HTTPS-only app endpoints.
- MCP: validate tool arguments against schema and bound call rates.
- Docker/VPS: terminate TLS at a hardened reverse proxy and apply limits at the proxy as defense in depth.

## Verification

1. Search for disabled verification: `grep -rnE "rejectUnauthorized\s*:\s*false|verify\s*=\s*False|VERIFYPEER.*(0|false)" .` and record hits.
2. Run `semgrep --config auto --json --output semgrep-api.json .`; triage CORS, CSRF, TLS and validation findings.
3. Write tests: malformed, oversized and type-confused payloads return 4xx; extra fields rejected.
4. Write throttle tests that exceed the limit and assert 429 and that header rotation does not bypass it.
5. On an authorized test instance, send a request with `Origin: https://evil.example` and assert no `Access-Control-Allow-Origin` reflection and no credentialed access (`curl -si -H "Origin: https://evil.example" URL`).
6. Replay a state-changing cookie-authenticated request without the CSRF token and assert rejection.
7. Webhook tests: bad signature, stale timestamp and replay all rejected.

## Acceptance criteria

- [ ] Every endpoint has an input schema and size limit.
- [ ] HTTPS enforced; no certificate verification disabled.
- [ ] Rate limits configured on auth and costly endpoints and proven by tests.
- [ ] CORS uses an explicit allowlist and never wildcard with credentials.
- [ ] CSRF protection active, with every exemption justified.
- [ ] Webhook signatures verified and handlers idempotent.

## Evidence to record

- Endpoint inventory with auth and schema per route.
- Rate-limit configuration per endpoint and throttle test output.
- CORS configuration and disallowed-origin test output.
- CSRF exemption list with justification and token-less replay results.
- Scanner report path and revision.
- Controls addressed: SC-04, SC-06, SC-12, SC-13, SC-16.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact API keys, bearer tokens and signatures.
- Never load-test, fuzz or probe endpoints on environments that are not explicitly authorized.
- Never reflect the request `Origin` or use `*` with credentials.
- Never trust client-supplied prices, roles, tenant IDs or `X-Forwarded-*` headers without verification.
- Never expose stack traces or internal errors in API responses.

## References

- OWASP API Security Top 10 (API2 Broken Authentication, API4 Unrestricted Resource Consumption, API8 Security Misconfiguration)
- OWASP ASVS V4, V5, V9, V13, V14.5
- OWASP Cheat Sheets: REST Security, CSRF Prevention, Rate Limiting
- CWE-20, CWE-319, CWE-352, CWE-770, CWE-942, CWE-307
- NIST SP 800-52

These references guide engineering practice; following them does not constitute compliance or certification.
