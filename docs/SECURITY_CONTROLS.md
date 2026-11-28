# Aether baseline security controls

Registry version 1. Generated from `apps/server/src/security/controls.ts`. Do not edit by hand; run `node apps/server/src/security/controlsDoc.ts --write`.

These 27 controls are Aether's initial baseline, not a complete security standard, and Aether never claims compliance or certification. Each project tracks every control's status (`not-applicable`, `unverified`, `verified`, `failed`), related findings and last verified revision in its Security Center. A control that was not executed is `unverified`, never passed.

## SC-01: Authentication

Verify proper authentication, credential handling and authentication lifecycle management.

**Applies when:** Any user, operator, service or API identity is authenticated.

**Verification**

- Enumerate every entry point and confirm each requires an authenticated identity or is intentionally public.
- Exercise login, logout, session expiry, account lockout and re-authentication for sensitive actions.
- Confirm credentials are never logged, echoed or returned in responses.

**Technology notes**

- `php-laravel`: Use the framework guard (Sanctum, Fortify, Breeze); never hand-roll session login.
- `react-node`: Authenticate on the server; client state is never proof of identity.
- `multi-tenant-saas`: Bind every session to one tenant and re-check it on tenant switch.
- `ai-agents-mcp`: MCP endpoints require a bearer or OAuth identity; no anonymous tool calls.

**Skills:** `authentication-security`, `secure-coding` · **Tools:** Semgrep, OWASP ZAP (authorized environments only)

**Evidence required:** Route inventory with auth requirement per route; Test results for the auth lifecycle.

**References:** OWASP ASVS V2, CWE-287, NIST SP 800-63B

## SC-02: API Key Protection

Prevent client-side secret exposure, committed credentials and unsafe API key storage.

**Applies when:** The project uses any third-party API key, token or service credential.

**Verification**

- Search built client bundles and mobile artifacts for key patterns.
- Confirm keys are loaded from server-side configuration or a secret store.
- Confirm keys are scoped and restricted at the provider where supported.

**Technology notes**

- `react-node`: Only intentionally public keys may use client env prefixes (VITE_, NEXT_PUBLIC_).
- `android-kotlin`: Never ship server secrets in the APK; use a backend proxy.
- `electron`: Keep secrets in the main process or OS keychain, never in renderer bundles.

**Skills:** `secrets-management`, `frontend-security` · **Tools:** Gitleaks, Semgrep

**Evidence required:** Redacted scanner output over source and build artifacts; Key storage location per key.

**References:** OWASP ASVS V14.3, CWE-798, CWE-312

## SC-03: Database Security

Verify database permissions, sensitive-data protection and data isolation.

**Applies when:** The project stores data in any database.

**Verification**

- List database users and confirm least privilege for the application account.
- Confirm sensitive columns are encrypted or hashed as appropriate.
- Attempt cross-tenant or cross-user reads in tests and confirm they fail.

**Technology notes**

- `multi-tenant-saas`: Tenant scoping is enforced in the data layer, not only in controllers.
- `wordpress-woocommerce`: Use a dedicated least-privilege DB user and a non-default table prefix.
- `docker-vps`: The database port is not exposed publicly.

**Skills:** `database-security`, `multi-tenant-security` · **Tools:** Semgrep, Trivy (config)

**Evidence required:** Grant listing for the application user; Isolation test results.

**References:** OWASP ASVS V8, CWE-284, CWE-311

## SC-04: HTTPS

Enforce appropriate encrypted transport, redirects and TLS configuration.

**Applies when:** The project serves or consumes traffic over a network.

**Verification**

- Confirm HTTP requests redirect to HTTPS for every public host.
- Check TLS protocol and cipher configuration on deployed endpoints (authorized targets only).
- Confirm outbound clients do not disable certificate verification.

**Technology notes**

- `docker-vps`: Terminate TLS with modern protocols only; redirect HTTP to HTTPS.
- `android-kotlin`: Disallow cleartext traffic in the network security config.
- `shopify`: Webhook and app endpoints must be HTTPS.

**Skills:** `infrastructure-security`, `api-security` · **Tools:** Trivy (config), Semgrep

**Evidence required:** Redirect and TLS check output per host; Absence of verification-disabling code.

**References:** OWASP ASVS V9, CWE-319, NIST SP 800-52

## SC-05: Password Hashing

Use appropriate modern password-hashing mechanisms and safe password verification.

**Applies when:** The project stores or verifies user passwords.

**Verification**

- Locate every password write and confirm a slow adaptive hash is used.
- Confirm verification uses constant-time comparison through the library.
- Confirm legacy hashes are rehashed on login where migration is needed.

**Technology notes**

- `php-laravel`: Use Hash::make (bcrypt/argon2id); never md5/sha1.
- `react-node`: Use argon2id or bcrypt with a cost reviewed for current hardware.
- `python`: Use argon2-cffi, bcrypt or passlib with a modern scheme.

**Skills:** `authentication-security` · **Tools:** Semgrep

**Evidence required:** Code references for hash and verify paths; Configured algorithm and cost.

**References:** OWASP Password Storage Cheat Sheet, CWE-916, NIST SP 800-63B §5.1.1

## SC-06: Server-Side Input Validation

Validate forms and untrusted inputs on the server rather than relying exclusively on frontend validation.

**Applies when:** The project accepts any external input (forms, APIs, webhooks, files, CLI, IPC).

**Verification**

- Map each input boundary to its server-side validator.
- Send malformed, oversized and type-confused payloads in tests and confirm rejection.

**Technology notes**

- `php-laravel`: Use Form Requests or Validator on every write route.
- `react-node`: Validate with a schema (zod, Effect Schema) at the server boundary.
- `electron`: Validate every IPC payload in the main process.
- `ai-agents-mcp`: Validate tool arguments against their schema before acting.

**Skills:** `secure-coding`, `api-security` · **Tools:** Semgrep

**Evidence required:** Boundary-to-validator map; Negative test results.

**References:** OWASP ASVS V5, CWE-20

## SC-07: Cross-Site Scripting Prevention

Verify output encoding, sanitization and safe rendering of untrusted content.

**Applies when:** The project renders HTML or rich content that can include untrusted data.

**Verification**

- Inventory raw-HTML sinks and confirm each input is sanitized or trusted.
- Inject script payloads into each untrusted field in tests and confirm they render inert.

**Technology notes**

- `react-node`: Avoid dangerouslySetInnerHTML; sanitize with DOMPurify when unavoidable.
- `php-laravel`: Use {{ }} escaping; audit every {!! !!}.
- `wordpress-woocommerce`: Escape on output with esc_html/esc_attr/wp_kses.
- `electron`: Treat renderer XSS as code execution; enable contextIsolation and a strict CSP.

**Skills:** `frontend-security`, `secure-coding` · **Tools:** Semgrep

**Evidence required:** Sink inventory; Payload test results.

**References:** OWASP XSS Prevention Cheat Sheet, CWE-79

## SC-08: Security Logging

Record suspicious activity and security-sensitive events without exposing credentials or private information.

**Applies when:** The project has authentication, authorization, payments or administrative actions.

**Verification**

- Trigger failed logins, permission denials and admin actions and confirm log entries.
- Search logs for secrets, tokens and passwords and confirm none appear.
- Confirm log retention is bounded.

**Technology notes**

- `multi-tenant-saas`: Include tenant and actor IDs; never log personal data in clear.
- `ai-agents-mcp`: Log tool invocations with redacted arguments.

**Skills:** `security-audit`, `incident-response` · **Tools:** Gitleaks (over log samples)

**Evidence required:** Sample redacted log entries per event type; Retention configuration.

**References:** OWASP Logging Cheat Sheet, CWE-532, CWE-778

## SC-09: Administrative Route Protection

Enforce server-side authentication and authorization for administrative routes and privileged operations.

**Applies when:** The project has admin panels, internal tools or privileged operations.

**Verification**

- List privileged routes and confirm authorization middleware on each.
- Call each as an unprivileged user in tests and confirm denial.

**Technology notes**

- `php-laravel`: Protect with middleware and policies, not hidden URLs.
- `wordpress-woocommerce`: Check capabilities with current_user_can and verify nonces.
- `multi-tenant-saas`: Separate platform-admin from tenant-admin roles.

**Skills:** `authorization-security` · **Tools:** Semgrep

**Evidence required:** Privileged route list with guard; Denial test results.

**References:** OWASP ASVS V4, CWE-285, CWE-862

## SC-10: Parameterized Database Queries

Prevent SQL injection using parameterized queries or appropriate secure database abstractions.

**Applies when:** The project issues database queries.

**Verification**

- Find string-built queries and confirm none include untrusted input.
- Run injection payloads against query parameters in tests.

**Technology notes**

- `php-laravel`: Audit DB::raw, whereRaw and orderByRaw with user input.
- `wordpress-woocommerce`: Use $wpdb->prepare for every dynamic query.
- `python`: Never format SQL strings; pass parameters to the driver.

**Skills:** `database-security`, `secure-coding` · **Tools:** Semgrep, Bandit

**Evidence required:** Raw-query inventory; Injection test results.

**References:** OWASP SQL Injection Prevention Cheat Sheet, CWE-89

## SC-11: Environment Variable Security

Review sensitive environment variables, deployment configuration and accidental secret exposure.

**Applies when:** The project uses environment variables or deployment configuration.

**Verification**

- Confirm .env files are ignored by git and absent from artifacts.
- Confirm debug or secret variables are not exposed through status or info endpoints.

**Technology notes**

- `docker-vps`: Do not bake secrets into images; use runtime secrets.
- `react-node`: Confirm build-time env injection exposes only public values.

**Skills:** `secrets-management`, `infrastructure-security` · **Tools:** Gitleaks, Trivy (image)

**Evidence required:** Ignore rules; Artifact scan output.

**References:** OWASP ASVS V14.1, CWE-526

## SC-12: Rate Limiting

Protect authentication endpoints, public APIs and resource-intensive operations against abuse.

**Applies when:** The project exposes login, signup, password reset, public APIs or expensive operations.

**Verification**

- Exceed configured limits in tests and confirm throttling responses.
- Confirm limits cannot be bypassed by rotating trivially controlled headers.

**Technology notes**

- `php-laravel`: Use RateLimiter or throttle middleware per route group.
- `react-node`: Rate-limit by account and IP; store counters server-side.
- `ai-agents-mcp`: Bound tool-call rates and cost per session.

**Skills:** `api-security` · **Tools:** Semgrep

**Evidence required:** Limit configuration per endpoint; Throttle test results.

**References:** OWASP API Security Top 10 API4, CWE-770, CWE-307

## SC-13: CORS Restrictions

Restrict cross-origin access appropriately and verify credential-sharing behavior.

**Applies when:** The project serves an API to browsers.

**Verification**

- Read the CORS configuration and confirm an explicit origin allowlist.
- Send requests from a disallowed origin and confirm no credentialed access.

**Technology notes**

- `react-node`: Never combine a reflected or wildcard origin with credentials.

**Skills:** `api-security`, `frontend-security` · **Tools:** Semgrep

**Evidence required:** CORS configuration; Disallowed-origin test results.

**References:** OWASP ASVS V14.5, CWE-942

## SC-14: Security Headers

Configure applicable CSP, HSTS, framing restrictions and other relevant security headers.

**Applies when:** The project serves web pages or a web view.

**Verification**

- Fetch representative pages and record CSP, HSTS, X-Content-Type-Options, frame restrictions and Referrer-Policy.

**Technology notes**

- `electron`: Set a restrictive CSP for every BrowserWindow.
- `shopify`: Embedded apps must set frame-ancestors for the shop domains.

**Skills:** `frontend-security`, `infrastructure-security` · **Tools:** OWASP ZAP (authorized environments only)

**Evidence required:** Header capture per page type.

**References:** OWASP Secure Headers Project, CWE-1021

## SC-15: Secure Session Cookies

Verify appropriate Secure, HttpOnly, SameSite, expiration and session lifecycle settings.

**Applies when:** The project uses cookies for sessions or authentication.

**Verification**

- Capture Set-Cookie headers after login and confirm Secure, HttpOnly and SameSite.
- Confirm session rotation on login and invalidation on logout.

**Technology notes**

- `php-laravel`: Review config/session.php: secure, http_only, same_site, lifetime.

**Skills:** `authentication-security` · **Tools:** OWASP ZAP (authorized environments only)

**Evidence required:** Set-Cookie capture; Session rotation test results.

**References:** OWASP Session Management Cheat Sheet, CWE-614, CWE-1004

## SC-16: CSRF Protection

Implement cross-site request forgery protection wherever applicable.

**Applies when:** The project performs state-changing requests authenticated by cookies.

**Verification**

- Replay a state-changing request without the token in tests and confirm rejection.
- Review CSRF exemptions and confirm each is justified (for example signed webhooks).

**Technology notes**

- `php-laravel`: Keep VerifyCsrfToken enabled; audit its exceptions.
- `wordpress-woocommerce`: Verify nonces on every form and AJAX action.

**Skills:** `frontend-security`, `api-security` · **Tools:** Semgrep

**Evidence required:** Exemption list with justification; Token-less replay test results.

**References:** OWASP CSRF Prevention Cheat Sheet, CWE-352

## SC-17: Secure Password Reset

Use expiring, single-use reset tokens with appropriate invalidation and secure delivery.

**Applies when:** The project offers password reset or account recovery.

**Verification**

- Confirm tokens are random, stored hashed, expire, and are invalidated after use or password change.
- Confirm reset responses do not reveal whether an account exists.
- Confirm the reset endpoint is rate limited (SC-12).

**Skills:** `authentication-security` · **Tools:** Semgrep

**Evidence required:** Token lifecycle test results; Response comparison for existing and missing accounts.

**References:** OWASP Forgot Password Cheat Sheet, CWE-640

## SC-18: Secure File Uploads

Validate actual file content, permitted types, size, storage isolation and executable-file restrictions.

**Applies when:** The project accepts file uploads.

**Verification**

- Upload files with spoofed extensions, oversized payloads and executable content in tests.
- Confirm stored files cannot be executed by the web server.

**Technology notes**

- `php-laravel`: Store outside the web root or on disk drivers that never execute PHP.
- `wordpress-woocommerce`: Restrict upload_mimes and block executable extensions.

**Skills:** `secure-coding`, `infrastructure-security` · **Tools:** Semgrep

**Evidence required:** Upload test results; Storage location and server execution rules.

**References:** OWASP File Upload Cheat Sheet, CWE-434

## SC-19: Server-Side Payment and Pricing Integrity

Verify product prices, discounts, payment totals and other business-critical calculations using trusted server-side information.

**Applies when:** The project takes payments, applies discounts or computes billable amounts.

**Verification**

- Tamper with price, quantity and discount fields in tests and confirm server recomputation.
- Confirm payment webhooks verify signatures and are idempotent.

**Technology notes**

- `wordpress-woocommerce`: Never trust client-posted prices; recompute from the catalog.
- `shopify`: Verify webhook HMAC signatures before acting on order data.
- `react-node`: Create Stripe sessions from server-side price IDs and verify webhook signatures.

**Skills:** `payment-security` · **Tools:** Semgrep

**Evidence required:** Tamper test results; Webhook verification code references.

**References:** OWASP Business Logic Security Cheat Sheet, CWE-602, CWE-345

## SC-20: Production Debug Protection

Prevent production exposure of stack traces, debugging interfaces and unnecessary internal details.

**Applies when:** The project is deployed to any non-development environment.

**Verification**

- Trigger errors against a production-like build and confirm generic responses.
- Confirm debug routes and consoles are unreachable.

**Technology notes**

- `php-laravel`: APP_DEBUG=false in production; remove Telescope/Debugbar exposure.
- `electron`: Disable devtools and remote debugging flags in production builds.

**Skills:** `release-readiness`, `infrastructure-security` · **Tools:** Semgrep

**Evidence required:** Error response capture; Production configuration values.

**References:** OWASP ASVS V7.4, CWE-489, CWE-209

## SC-21: Vulnerable Dependency Detection

Identify vulnerable packages and implement verified remediation where appropriate.

**Applies when:** The project has third-party dependencies.

**Verification**

- Run a lockfile-based scanner and record findings with affected versions.
- Confirm each remediation by rescanning and running the test suite.

**Technology notes**

- `react-node`: npm/pnpm audit or OSV-Scanner against the lockfile.
- `php-laravel`: composer audit.
- `python`: pip-audit or OSV-Scanner.
- `docker-vps`: Scan base images with Trivy.

**Skills:** `dependency-security` · **Tools:** OSV-Scanner, npm audit, Composer audit, Trivy

**Evidence required:** Scanner output with revision; Rescan after remediation.

**References:** OWASP Top 10 A06, CWE-1104

## SC-22: Unnecessary Dependency Removal

Identify unused dependencies and safely reduce unnecessary attack surface.

**Applies when:** The project has third-party dependencies.

**Verification**

- Run an unused-dependency analysis and confirm candidates with a search for imports.
- Remove confirmed candidates and confirm build and tests pass.

**Technology notes**

- `js-ts`: Use knip or depcheck to find unused packages.

**Skills:** `dependency-security` · **Tools:** knip

**Evidence required:** Analysis output; Build and test results after removal.

**References:** OWASP Top 10 A06, CWE-1104

## SC-23: Exposed Sensitive Files

Inspect public directories and deployment artifacts for exposed configuration, backups and sensitive files.

**Applies when:** The project publishes a web root, static bundle or downloadable artifact.

**Verification**

- List files in public directories and artifacts and flag config, backup, VCS and key files.
- Request known sensitive paths on authorized environments and confirm denial.

**Technology notes**

- `wordpress-woocommerce`: Check for wp-config backups, debug.log and exposed .git.
- `docker-vps`: Confirm .git, .env and backup files are not served.

**Skills:** `infrastructure-security`, `release-readiness` · **Tools:** Gitleaks, Trivy (filesystem)

**Evidence required:** Artifact file listing; Sensitive-path request results.

**References:** OWASP WSTG-CONF-04, CWE-538

## SC-24: Git History Secret Scanning

Scan applicable Git history for accidentally committed credentials.

**Applies when:** The project is a Git repository.

**Verification**

- Run a history-wide secret scan and record redacted findings with commit references.

**Skills:** `secrets-management` · **Tools:** Gitleaks

**Evidence required:** Redacted scan report with scanned revision range.

**References:** CWE-798, CWE-540

## SC-25: Compromised Credential Remediation

Identify leaked credentials requiring revocation, replacement or other remediation. Credential rotation requires appropriate authorization.

**Applies when:** Any secret was found in source, history, artifacts or logs (SC-02, SC-11, SC-23, SC-24).

**Verification**

- List each exposed credential by type and location (redacted).
- Record the owner's authorization and the revocation or rotation outcome.
- Confirm the old credential no longer works.

**Skills:** `secrets-management`, `incident-response` · **Tools:** Gitleaks

**Evidence required:** Redacted exposure list; Rotation record with authorization.

**References:** NIST SP 800-61, CWE-798

## SC-26: Comprehensive Security Review

Conduct evidence-backed security reviews across applicable technology-specific security profiles.

**Applies when:** Before a release or after significant security-relevant change.

**Verification**

- Determine applicable profiles and controls for the project.
- Review each applicable control with evidence; record unverified controls explicitly.

**Technology notes**

- `ai-agents-mcp`: Review prompt-injection resistance, tool permission boundaries and sandboxing.
- `electron`: Review IPC validation, contextIsolation, nodeIntegration and navigation guards.
- `multi-tenant-saas`: Review tenant isolation on every data path.

**Skills:** `security-audit` · **Tools:** Semgrep, Gitleaks, OSV-Scanner

**Evidence required:** Review report listing each control as verified, failed or unverified with evidence.

**References:** OWASP ASVS, OWASP WSTG, NIST SSDF SP 800-218

## SC-27: Security Testing and Reporting

Test all remediations and produce reports identifying actual evidence, verified fixes, unresolved findings and untested controls.

**Applies when:** Any remediation or release assessment.

**Verification**

- Re-run the detecting check after each fix and attach the result.
- Publish a report separating verified fixes, unresolved findings and untested controls.

**Skills:** `security-audit`, `release-readiness` · **Tools:** All configured scanner adapters

**Evidence required:** Before and after results per finding; Final report with audited revision.

**References:** NIST SSDF SP 800-218 RV.2, OWASP WSTG
