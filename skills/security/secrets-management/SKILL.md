---
name: secrets-management
description: Keep credentials out of source, client bundles, images and git history, and drive remediation when a secret leaks. Use when handling API keys, tokens, env files, deployment configuration, or when a scanner finds a credential.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-02, SC-11, SC-24, SC-25"
  activation-keywords: "secret, api key, token, credential, .env, environment variable, gitleaks, leaked key, private key, rotate key, vite_, next_public_"
  activation-paths: "**/.env*, **/config/**, **/*secret*, **/*credential*, **/docker-compose*, **/Dockerfile*, **/.github/workflows/**"
  activation-dependencies: "dotenv, vlucas/phpdotenv, python-dotenv, @aws-sdk/client-secrets-manager, hashicorp-vault, node-vault, sops, doppler"
  permissions: "read"
---

# Secrets Management

Secrets (API keys, tokens, passwords, private keys, signing keys) must be stored, delivered and rotated deliberately. This skill prevents secrets from reaching source, client bundles, mobile or desktop artifacts, container layers, logs and git history, and defines a safe, authorized remediation flow when one is exposed.

## When this skill activates

Activate when a task introduces or reads an API key or token, edits `.env` or deployment configuration, adds client-side environment variables, builds Docker images or CI workflows that use credentials, runs or reviews a secret scan, or when any credential appears in code, history, artifacts or logs.

## Instructions

1. Inventory every secret the project uses: provider, purpose, where it is stored, who can read it, and whether it can be scoped or restricted at the provider. Controls: SC-02.
2. Load secrets from server-side configuration or a secret store (environment injected at runtime, Vault, cloud secret manager, SOPS). Commit only `.env.example` with placeholders; ensure `.env*` is in `.gitignore` and in `.dockerignore`. Controls: SC-11.
3. Separate public from secret values. Only intentionally public keys may use client prefixes (`VITE_`, `NEXT_PUBLIC_`, `REACT_APP_`, `PUBLIC_`); a server secret behind such a prefix is a leak.
4. Never bake secrets into images or build args that persist in layers; use runtime env, orchestrator secrets, or BuildKit `--mount=type=secret`.
5. Never ship server secrets in mobile (APK/IPA) or desktop renderer bundles; use a backend proxy or keep them in the main process or OS keychain.
6. Scope and restrict keys at the provider (IP, referrer, API restrictions, read-only roles) and keep separate keys per environment.
7. Prevent regression: add a pre-commit or CI secret scan, and block commits containing high-confidence matches.
8. Scan history for committed credentials, not just the working tree. Controls: SC-24.
9. On a confirmed exposure, treat the credential as compromised. Record the type, location and commit (redacted), obtain the owner's authorization, then revoke or rotate at the provider, update consumers, confirm the old credential no longer works, and only then consider history rewriting (which needs explicit approval and does not replace rotation). Controls: SC-25.
10. Ensure logs, error pages and status endpoints never print environment variables or tokens.

Technology notes:

- PHP/Laravel: `.env` outside the web root, `php artisan config:cache` in production, never expose `phpinfo()` or debug pages; rotate `APP_KEY` carefully because it invalidates encrypted data and sessions.
- JS/TS/React/Node: audit build output (`dist/`, `.next/`) for key patterns; use `process.env` only on the server.
- WordPress/WooCommerce: keep keys in `wp-config.php` above the web root or in env; check for `wp-config.php.bak` and `debug.log`.
- Shopify: app API secret and webhook secret only on the server; theme code can never hold secrets.
- Python: `pydantic-settings` or `os.environ`; no keys in notebooks or settings modules committed to git.
- Android/Kotlin: keep secrets out of `BuildConfig` and `strings.xml`.
- Electron: keep secrets in the main process or `safeStorage`/OS keychain.
- Docker/VPS: runtime secrets, file permissions `600`, not in `docker inspect` output via env where avoidable.
- MCP: keep server credentials out of tool definitions and prompts.

## Verification

1. Working tree: `gitleaks detect --no-git -v --redact --report-format json --report-path gitleaks-tree.json`.
2. History: `gitleaks detect -v --redact --report-format json --report-path gitleaks-history.json`; record the scanned revision range.
3. Built artifacts: `gitleaks detect --no-git --source dist/ -v --redact`, and `trivy fs --scanners secret .` or `trivy image --scanners secret <image>`.
4. Confirm ignore rules: `git check-ignore -v .env` and `git ls-files | grep -E "\.env($|\.)"` must list only examples.
5. Grep client bundles for prefixed variables: `grep -rnE "(VITE_|NEXT_PUBLIC_)[A-Z_]*(SECRET|KEY|TOKEN)" .` and review each.
6. After rotation, prove the old credential fails using an authorized, non-destructive provider call and record only the status code.

## Acceptance criteria

- [ ] No secrets in source, client bundles, images, mobile or desktop artifacts, or logs.
- [ ] `.env` files are gitignored and dockerignored; only `.env.example` is committed.
- [ ] Keys are loaded from server-side config or a secret store and scoped at the provider.
- [ ] History scan completed with redacted report and revision range.
- [ ] Every confirmed exposure has an authorized rotation record and a verified revocation.
- [ ] A secret scan runs in CI or pre-commit.

## Evidence to record

- Redacted scanner reports (tree, history, artifacts) with revision range.
- Secret inventory (names, locations, scope; never values).
- Ignore-rule output.
- Rotation record: who authorized, when, and revocation proof.
- Controls addressed: SC-02, SC-11, SC-24, SC-25.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets in chat, logs, reports, findings or commit messages; always redact (for example first 4 characters plus length).
- Never rotate, revoke or use a leaked credential without the owner's authorization, and never test a leaked credential against production systems.
- Never run active scanning against environments that are not explicitly authorized.
- Never treat deleting the file or rewriting history as remediation; the credential must be rotated.
- Never place secrets in URLs, query strings, or client-side code.

## References

- OWASP ASVS V2.10, V6 (Stored Cryptography), V14.1, V14.3; OWASP Secrets Management Cheat Sheet
- OWASP Top 10 A02 Cryptographic Failures, A05 Security Misconfiguration
- CWE-798, CWE-312, CWE-526, CWE-540
- NIST SP 800-61 (incident handling), NIST SP 800-57 (key management)

These references guide engineering practice; following them does not constitute compliance or certification.
