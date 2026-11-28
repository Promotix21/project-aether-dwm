---
name: secure-coding
description: Apply secure coding fundamentals (server-side input validation, output encoding, safe queries, safe file uploads, error handling) while writing or reviewing application code. Use whenever code accepts external input, renders untrusted data, handles uploads, or builds queries.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-01, SC-06, SC-07, SC-10, SC-18"
  activation-keywords: "input validation, sanitize, sanitization, untrusted input, injection, xss, sql injection, file upload, escape output, deserialization, path traversal"
  activation-paths: "**/controllers/**, **/routes/**, **/handlers/**, **/validators/**, **/requests/**, **/*upload*"
  activation-dependencies: "zod, joi, yup, class-validator, express-validator, dompurify, laravel/framework, pydantic, marshmallow"
  permissions: "read"
---

# Secure Coding

Secure coding is the baseline discipline for any code that crosses a trust boundary. This skill makes the agent treat every external value (HTTP body, query string, header, webhook, file, IPC message, CLI argument, tool argument) as hostile until it has been validated on the server, and make sure data is encoded for the sink it reaches (HTML, SQL, shell, path, URL).

## When this skill activates

Activate when a task adds or changes code that reads external input, writes to a database, renders HTML or rich text, accepts file uploads, spawns processes, parses structured formats (JSON, XML, YAML, pickle), or builds paths and URLs from variable data. Also activate when the user mentions validation, sanitization, injection or XSS.

## Instructions

1. Map the trust boundaries touched by the change. List each entry point (route, handler, queue consumer, IPC channel, CLI flag) and the data it receives. Controls: SC-06.
2. Validate on the server with an allowlist schema at the boundary: type, length, range, format, enum. Reject unknown fields rather than silently ignoring them. Frontend validation is a usability aid only.
3. Normalize before validating (Unicode normalization, trimming, canonical paths) and validate before using. Never validate then re-decode.
4. Use parameterized queries or the ORM query builder for every database call. Never concatenate untrusted values into SQL, shell commands, LDAP filters, regexes or file paths. Controls: SC-10.
5. Encode output for the destination context. Prefer framework auto-escaping and treat every raw-HTML sink as a finding until proven sanitized. Controls: SC-07.
6. For file uploads: check size limits first, verify content by magic bytes rather than the client MIME type or extension, generate a random server-side filename, store outside the web root or on a non-executing store, and never serve uploads from the application origin with an executable type. Controls: SC-18.
7. Avoid dangerous primitives: `eval`, `new Function`, `child_process.exec` with interpolated strings, `pickle.loads` on untrusted data, `unserialize()`, `yaml.load` without a safe loader, XML parsers with external entities enabled.
8. Fail closed and return generic errors to callers. Log the detail server-side without secrets or personal data.
9. Use constant-time comparison for tokens and signatures, and a CSPRNG for any security token (`crypto.randomBytes`, `random_bytes`, `secrets`).
10. Keep authentication and session code to well-reviewed libraries; see the authentication-security skill. Controls: SC-01.

Technology notes:

- PHP/Laravel: use Form Requests, `{{ }}` escaping, `Storage` disks that never execute PHP; audit `DB::raw`, `whereRaw`, `{!! !!}`, `unserialize`.
- JS/TS/React/Node: schema-validate with zod or Effect Schema at the server edge; avoid `dangerouslySetInnerHTML`; use `execFile` with argument arrays instead of `exec`; resolve and check paths against an allowed root.
- WordPress/WooCommerce: `sanitize_text_field` on input, `esc_html`/`esc_attr`/`wp_kses` on output, `$wpdb->prepare`, nonce plus `current_user_can` on every handler.
- Python: pydantic models at the boundary, DB-API parameters, `subprocess.run([...], shell=False)`, `yaml.safe_load`.
- Shopify: treat theme Liquid variables as encoded by default; use `| escape` and avoid `| raw`-style output of customer data.

## Verification

1. Run `semgrep --config auto --json --output semgrep.json .` and triage injection, XSS and deserialization findings. Evidence: the JSON report and triage notes.
2. Write negative tests for every changed boundary: oversized payload, wrong type, extra fields, null bytes, path traversal (`../`), Unicode confusables. Evidence: test names and pass output.
3. For SQL sinks, add a test that passes `' OR 1=1 --` and a quote-bearing value and asserts the result set and query shape are unchanged.
4. For HTML sinks, add a test that stores `<img src=x onerror=alert(1)>` and asserts it renders inert.
5. For uploads, add tests with a renamed `.php`/`.html` file, a polyglot, and a file over the size limit; assert rejection and non-executable storage.
6. Run `grep -rnE "(eval\(|new Function|dangerouslySetInnerHTML|innerHTML\s*=|unserialize\(|shell=True)" <changed paths>` and record each hit with a disposition.

## Acceptance criteria

- [ ] Every new or changed input boundary has a server-side schema validator.
- [ ] No string-built SQL, shell or path containing untrusted input remains.
- [ ] Every raw-HTML sink is sanitized or documented as trusted.
- [ ] Uploads are verified by content, size-limited, renamed and stored non-executable.
- [ ] Negative tests exist and pass; scanner results are attached.
- [ ] Error responses are generic and logs contain no secrets.

## Evidence to record

- Boundary-to-validator map (file and line references).
- Semgrep report path and revision; triage decisions for each finding.
- Negative and injection test results.
- Sink inventory (raw HTML, raw SQL, process spawn) with dispositions.
- Controls addressed: SC-01, SC-06, SC-07, SC-10, SC-18.

## Never

- Never claim a check passed if it did not run; record unrun checks as unverified.
- Never print or store raw secrets; redact tokens, keys and passwords in logs, reports and evidence.
- Never run active scanning or exploit payloads against environments that are not explicitly authorized; use local or test instances.
- Never rely on client-side validation, `Content-Type` headers or file extensions as the only check.
- Never silence a scanner finding without a written justification.
- Never roll your own cryptography, sanitizer or HTML parser.

## References

- OWASP ASVS V5 (Validation, Sanitization and Encoding), V12 (Files and Resources)
- OWASP Top 10 A03 Injection; OWASP Cheat Sheets: Input Validation, SQL Injection Prevention, XSS Prevention, File Upload
- CWE-20, CWE-79, CWE-89, CWE-434, CWE-22, CWE-502
- NIST SSDF SP 800-218 PW.5, PW.7

These references guide engineering practice; following them does not constitute compliance or certification.
