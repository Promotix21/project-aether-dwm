---
name: authentication-security
description: Design and review authentication, password hashing, session cookies and password reset flows. Use when code touches login, logout, sessions, tokens, MFA, OAuth, or account recovery.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-01, SC-05, SC-15, SC-17"
  activation-keywords: "login, logout, session, password, oauth, jwt, mfa, sign in, sign up, password reset, forgot password, cookie, bearer token"
  activation-paths: "**/auth/**, **/*login*, **/*session*, **/*password*, **/middleware/**, config/session.php"
  activation-dependencies: "passport, next-auth, @auth/core, jsonwebtoken, laravel/sanctum, laravel/fortify, laravel/breeze, bcrypt, argon2, passlib, django-allauth"
  permissions: "read"
---

# Authentication Security

Authentication proves who or what is calling the system. This skill covers identity verification, credential storage, session and cookie lifecycle, and recovery flows, so that identity is established on the server with modern primitives and cannot be bypassed, fixated or enumerated.

## When this skill activates

Activate when a task creates or modifies login, registration, logout, session or token handling, password storage or comparison, MFA, OAuth/OIDC integration, API key or bearer authentication, cookie settings, or password reset and account recovery.

## Instructions

1. Enumerate every entry point and mark it authenticated or intentionally public. Default new routes to authenticated. Controls: SC-01.
2. Use the framework or a vetted library for authentication; do not hand-roll session login or token signing. Client state (localStorage flags, hidden fields) is never proof of identity.
3. Hash passwords with argon2id (preferred) or bcrypt with a reviewed cost; never md5, sha1 or unsalted sha256. Compare through the library (constant time). Rehash legacy hashes on successful login. Controls: SC-05.
4. Enforce a password policy aligned with NIST SP 800-63B: minimum length (8+, prefer 12+), allow long passphrases, check against breached-password lists, no forced composition rules.
5. Throttle login, MFA and reset endpoints per account and per IP, with generic error messages that do not reveal whether an account exists (coordinate with api-security rate limiting).
6. Sessions: regenerate the session ID on login and privilege change, invalidate server-side on logout, set idle and absolute timeouts. Cookies must set `Secure`, `HttpOnly` and `SameSite=Lax` or `Strict`, with a narrow path and domain. Controls: SC-15.
7. JWTs: pin the algorithm, verify `exp`, `iss` and `aud`, keep lifetimes short, store refresh tokens server-side or rotate them with reuse detection, and never accept `alg: none`.
8. Password reset: generate a CSPRNG token, store only its hash, expire it in 15-60 minutes, make it single-use, invalidate on password change, invalidate other sessions, and respond identically for known and unknown accounts. Controls: SC-17.
9. Offer MFA (TOTP or WebAuthn) for privileged accounts; require re-authentication before sensitive actions such as email change or payout settings.
10. Never log, echo or return credentials, tokens or reset links; redact them in error reports.

Technology notes:

- PHP/Laravel: use Sanctum/Fortify/Breeze; `Hash::make`; review `config/session.php` (`secure`, `http_only`, `same_site`, `lifetime`); `RateLimiter::for('login')`.
- JS/TS/React/Node: authenticate on the server; use `httpOnly` cookies over localStorage for session tokens; `jose` or `jsonwebtoken` with explicit `algorithms`.
- WordPress/WooCommerce: rely on core auth; never replace `wp_check_password`; protect `xmlrpc.php` and `wp-login.php` with throttling.
- Python: `argon2-cffi` or `passlib`; Django `PASSWORD_HASHERS` with Argon2 first; `SESSION_COOKIE_SECURE=True`.
- Android/Kotlin: store tokens in EncryptedSharedPreferences or Keystore, use AppAuth for OAuth with PKCE.
- MCP: remote MCP endpoints require a bearer or OAuth identity; no anonymous tool calls.

## Verification

1. Produce a route inventory with the auth requirement per route; for example `php artisan route:list --json` or a grep of route definitions. Evidence: the inventory file.
2. Run `semgrep --config auto --json --output semgrep-auth.json .` and review auth, JWT and hashing findings.
3. Write tests for the lifecycle: login success and failure, lockout/throttle, logout invalidation, session expiry, session ID rotation, and re-authentication for sensitive actions.
4. Capture `Set-Cookie` after login on an authorized test instance (`curl -si ... | grep -i set-cookie`) and confirm `Secure`, `HttpOnly`, `SameSite`.
5. Reset flow tests: token expires, token reuse fails, old sessions die, response is identical for missing accounts, endpoint is throttled.
6. Locate every password write with `grep -rnE "(md5|sha1|Hash::make|bcrypt|argon2)"` and record the algorithm and cost.
7. Run `gitleaks detect --no-git -v --redact` to confirm no credentials live in source.

## Acceptance criteria

- [ ] Every route is authenticated or documented as public.
- [ ] Passwords use argon2id or bcrypt; legacy hashes are migrated.
- [ ] Session cookies are Secure, HttpOnly and SameSite; sessions rotate and expire.
- [ ] Reset tokens are random, hashed, expiring, single-use, and non-enumerating.
- [ ] Login and reset endpoints are rate limited.
- [ ] Credentials never appear in logs or responses.
- [ ] Lifecycle tests exist and pass.

## Evidence to record

- Route inventory with auth requirement.
- Hash and verify code references plus configured algorithm and cost.
- Set-Cookie capture (values redacted) and session rotation test output.
- Reset token lifecycle test results and response comparison.
- Controls addressed: SC-01, SC-05, SC-15, SC-17.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact passwords, tokens, cookies and reset links.
- Never run credential-stuffing, brute-force or other active scanning against environments that are not explicitly authorized.
- Never store passwords reversibly or in plaintext, and never email them.
- Never trust a JWT without verifying signature, algorithm, expiry and audience.
- Never reveal whether an account exists through messages or timing.

## References

- OWASP ASVS V2 (Authentication), V3 (Session Management)
- OWASP Top 10 A07 Identification and Authentication Failures; OWASP Cheat Sheets: Authentication, Session Management, Password Storage, Forgot Password
- CWE-287, CWE-307, CWE-384, CWE-614, CWE-640, CWE-916, CWE-1004
- NIST SP 800-63B

These references guide engineering practice; following them does not constitute compliance or certification.
