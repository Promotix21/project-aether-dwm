---
name: frontend-security
description: Secure browser-facing code against XSS, CSRF, secret exposure, weak CORS and missing security headers. Use when working on UI components, templates, client-side config, CSP, or cookie-based browser flows.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-02, SC-07, SC-13, SC-14, SC-16"
  activation-keywords: "xss, csp, content security policy, dangerouslysetinnerhtml, innerhtml, sanitize html, security headers, hsts, clickjacking, localstorage token, csrf token, iframe, frame-ancestors"
  activation-paths: "**/components/**, **/pages/**, **/templates/**, **/views/**, **/*.tsx, **/*.jsx, **/*.vue, **/*.blade.php, **/*.liquid, **/next.config.*, **/vite.config.*"
  activation-dependencies: "react, react-dom, vue, next, svelte, dompurify, helmet, @angular/core, sanitize-html, isomorphic-dompurify"
  permissions: "read"
---

# Frontend Security

The browser executes whatever markup and script it receives, so frontend defects become account takeover. This skill covers safe rendering of untrusted content, keeping secrets out of client bundles, CORS and CSRF behavior seen from the browser, and the response headers that constrain what a page can do.

## When this skill activates

Activate when a task renders user-supplied or third-party content, adds raw HTML sinks, touches client-side environment variables, stores tokens in the browser, configures CSP or other response headers, embeds iframes or third-party scripts, or builds forms and fetch calls that rely on cookies.

## Instructions

1. Inventory raw-HTML sinks: `dangerouslySetInnerHTML`, `innerHTML`, `outerHTML`, `insertAdjacentHTML`, `document.write`, `v-html`, Blade `{!! !!}`, Liquid `| raw`-style output, `echo` without `esc_*` in WordPress. Remove each or sanitize with a maintained library (DOMPurify with a strict config). Controls: SC-07.
2. Prefer framework escaping by default. Never build HTML with string concatenation of untrusted data. Validate URLs before using in `href`/`src` (block `javascript:` and `data:` schemes).
3. Keep secrets out of the client. Only intentionally public values may use client prefixes (`VITE_`, `NEXT_PUBLIC_`); inspect the built bundle for keys. Controls: SC-02.
4. Do not store session tokens in `localStorage` where XSS can read them; prefer `HttpOnly` `Secure` `SameSite` cookies set by the server.
5. CSRF: for cookie-authenticated mutations, send the anti-CSRF token header, use `SameSite`, and never perform state changes on GET. Controls: SC-16.
6. CORS from the browser perspective: `credentials: "include"` only to allowlisted origins; the server must not reflect origins (see api-security). Controls: SC-13.
7. Set response headers for every page type: a restrictive `Content-Security-Policy` (no `unsafe-inline`/`unsafe-eval` where feasible, nonces or hashes for inline scripts, `frame-ancestors`), `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy`, and frame restrictions. Controls: SC-14.
8. Third-party scripts: self-host or pin with Subresource Integrity (`integrity` + `crossorigin`), minimize tag managers, and review what each can access.
9. Links with `target="_blank"` get `rel="noopener noreferrer"`; `postMessage` handlers check `event.origin`.
10. Do not expose sensitive data in client state, source maps in production, or HTML comments.

Technology notes:

- JS/TS/React/Node: React escapes by default; the risk is `dangerouslySetInnerHTML`, `href` injection, and SSR serialization of state (escape `</script>` in JSON). Use `helmet` or framework header config.
- PHP/Laravel: `{{ }}` escapes; audit `{!! !!}`; `@csrf` in forms; `VerifyCsrfToken` exceptions; set headers in middleware.
- WordPress/WooCommerce: `esc_html`, `esc_attr`, `esc_url`, `wp_kses_post`; nonces on forms and AJAX.
- Shopify: Liquid auto-escapes output filters selectively; use `| escape`; Shopify embedded apps need `frame-ancestors` for shop domains.
- Electron: renderer XSS is code execution; see desktop-security.
- Android WebView: see mobile-security.

## Verification

1. Run `semgrep --config auto --json --output semgrep-fe.json .` and triage XSS, open redirect and CSP findings.
2. Sink inventory: `grep -rnE "(dangerouslySetInnerHTML|innerHTML|insertAdjacentHTML|document\.write|v-html|\{!!)" src app resources` with a disposition per hit.
3. Payload tests: store `"><img src=x onerror=alert(1)>` and `javascript:alert(1)` in each untrusted field and assert they render inert (component or Playwright tests).
4. Bundle scan: `gitleaks detect --no-git --source dist/ -v --redact` and grep the bundle for `sk_`, `AKIA`, and private key headers.
5. Capture headers on an authorized instance: `curl -sI https://<host>/` and per page type; record CSP, HSTS, nosniff, frame restrictions and Referrer-Policy.
6. Replay a mutating request without the CSRF token and assert rejection.
7. `npm audit --json` for client libraries, since vulnerable UI packages are frequent XSS sources.

## Acceptance criteria

- [ ] Every raw-HTML sink is removed or sanitized with a strict allowlist.
- [ ] No server secret is present in client source or bundles.
- [ ] Session tokens are not readable from JavaScript.
- [ ] CSP, HSTS, nosniff, framing and referrer headers are set for each page type.
- [ ] CSRF protection and CORS allowlists are verified from the browser side.
- [ ] Third-party scripts are pinned with SRI or removed.

## Evidence to record

- Sink inventory with dispositions.
- Payload test results.
- Header capture per page type.
- Bundle scan output (redacted) with build revision.
- Controls addressed: SC-02, SC-07, SC-13, SC-14, SC-16.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact keys found in bundles.
- Never run ZAP or other active scanners against sites that are not explicitly authorized; use local or staging targets you own.
- Never rely on client-side sanitization or validation as the only defense.
- Never disable CSP or add `unsafe-inline` to silence an error without documenting the risk.
- Never put tokens in URLs or `localStorage` for convenience.

## References

- OWASP ASVS V5.3, V13, V14.4, V14.5; OWASP MASVS-PLATFORM for web views
- OWASP Top 10 A03 Injection, A05 Security Misconfiguration; OWASP XSS Prevention, CSRF Prevention, Content Security Policy and Secure Headers Project
- CWE-79, CWE-352, CWE-942, CWE-1021, CWE-798
- NIST SP 800-53 SI-10 (guidance only)

These references guide engineering practice; following them does not constitute compliance or certification.
