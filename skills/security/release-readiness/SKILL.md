---
name: release-readiness
description: Run a pre-release security gate that checks debug exposure, sensitive files in artifacts, secrets, dependencies and open findings, and produces a go or no-go with evidence. Use before deploying, shipping or going live.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-20, SC-23, SC-27"
  activation-keywords: "deploy, release, ship, production, go live, launch, release candidate, pre-release, rollout, publish build, cut a release"
  activation-paths: "**/.github/workflows/**, **/deploy/**, **/release*, **/CHANGELOG*, **/Dockerfile*, **/.deploy-policy.yml, **/dist/**, **/build/**"
  activation-dependencies: ""
  permissions: "read, run-scanners"
---

# Release Readiness

Release readiness is a security gate before code reaches a non-development environment. It confirms the artifact contains only what should ship, debug features are off, secrets and sensitive files are absent, dependencies are acceptable, and unresolved findings are known, and it reports a clear go, conditional go or no-go with evidence. It never performs the deployment itself.

## When this skill activates

Activate when a task mentions deploying, releasing, shipping, going live, tagging a release, building a production artifact, or promoting to staging or production. Activation is an assessment only; a passing gate is not authorization to deploy, and the user or an established deploy workflow must still approve.

## Instructions

1. Pin what is being released: git SHA, branch, build artifact path, target environment and the deployment method. Do not assume `main` is production; verify the source and target independently. Controls: SC-27.
2. Production debug protection: confirm debug and development modes are off (`APP_DEBUG=false`, `NODE_ENV=production`, `WP_DEBUG=false`, Django `DEBUG=False`), debug tools (Telescope, Debugbar, phpinfo, Adminer, Swagger UI, profilers, source maps) are removed or protected, and error pages are generic. Electron and mobile builds disable devtools and are not debuggable. Controls: SC-20.
3. Artifact inspection: list every file in the artifact or public directory and flag `.env*`, `.git`, backups (`*.bak`, `*.sql`, `*.zip`, `*.old`), logs, private keys, config files, test fixtures, and source maps. Controls: SC-23.
4. Secrets: scan the working tree, the artifact and, where applicable, history; any hit blocks the release until handled by secrets-management or incident-response.
5. Dependencies: run lockfile scans and require no unaccepted critical or high production vulnerabilities (see dependency-security); confirm lockfiles are committed and the build is reproducible.
6. Open findings: pull the open Aether findings and failed or unverified controls; classify each as blocker, accepted risk (with owner and expiry) or deferred.
7. Required checks: tests, type checks and build pass on the exact SHA; security tests for changed code exist.
8. Run the Deployment Gate checklist: project, environment, live URL, remote host and doc root, source branch and SHA, source and target directories, shared assets, DB changes, files to delete, backup location, method, dry-run result and smoke tests. If any field is unknown, the result is no-go.
9. Define smoke tests and rollback: HTTPS reachable, auth required on protected routes, headers present, sensitive paths denied, and a documented rollback and backup.
10. Produce the decision: go, conditional go (list conditions) or no-go (list blockers), plus untested controls. Controls: SC-27.

Technology notes:

- PHP/Laravel: `php artisan config:cache route:cache`, document root `public/`, `composer install --no-dev --optimize-autoloader`, `APP_DEBUG=false`.
- JS/TS/React/Node: production build, no source maps unless intended, no client-exposed secrets, `npm ci --omit=dev`.
- WordPress/WooCommerce: no `debug.log`, no `wp-config.php` backups, correct file permissions, plugins updated.
- Shopify: theme check passes, no secrets in theme assets, webhooks verified.
- Docker/VPS: image scanned, non-root user, only needed ports, `.dockerignore` excludes secrets and `.git`.
- Android/Electron: release-signed, not debuggable, cleartext off, devtools off.
- AI agents/MCP: tool permissions and approvals reviewed.

## Verification

1. `git rev-parse HEAD` and `git status --porcelain` to prove the exact, clean revision.
2. `gitleaks detect --no-git -v --redact --source <artifact-dir>` and `gitleaks detect -v --redact`.
3. `find <artifact-dir> -type f \( -name ".env*" -o -name "*.bak" -o -name "*.sql" -o -name "*.pem" -o -name "*.map" -o -name "debug.log" -o -path "*/.git/*" \)` and attach the listing.
4. `osv-scanner --format json -r .`, `npm audit --json --omit=dev`, `composer audit --format=json`.
5. `trivy config .` and `trivy image <image>` for containerized releases; `semgrep --config auto --json --output semgrep.json .`
6. Production-like error check on an authorized staging target: request a nonexistent route and an invalid input and confirm generic responses without stack traces.
7. After an approved deploy only: smoke tests against the authorized live URL (`curl -sI`, sensitive path probes) with results recorded; a clean transfer exit code alone is not success.

## Acceptance criteria

- [ ] Exact SHA, source, target and method are recorded and verified; no field is guessed.
- [ ] Debug modes and tools are off or unreachable in the release configuration.
- [ ] The artifact contains no sensitive files, secrets or source maps unless intended.
- [ ] Dependency scan has no unaccepted critical or high production issues.
- [ ] Open findings and unverified controls are listed with a disposition each.
- [ ] Tests and build pass on the release SHA; rollback and backup are defined.
- [ ] A go, conditional go or no-go decision is documented.

## Evidence to record

- Release identity: SHA, branch, artifact checksum, target environment.
- Artifact file listing and secret scan outputs (redacted).
- Dependency scan output and debug-configuration values.
- Findings disposition table and the Deployment Gate fields.
- Controls addressed: SC-20, SC-23, SC-27.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact scanner hits and configuration values.
- Never run active scanning or sensitive-path probes against environments that are not explicitly authorized.
- Never treat a passing gate as deployment authorization, and never deploy as a side effect of this skill.
- Never assume main, the current checkout or a same-named directory is production.
- Never use blind rsync of a whole repository into a document root, or `--delete` without verified scope.
- Never state that the release is compliant or certified.

## References

- OWASP ASVS V7.4, V14 (Configuration, Build and Deploy); OWASP WSTG-CONF-04
- OWASP Top 10 A05 Security Misconfiguration, A06 Vulnerable Components
- CWE-209, CWE-489, CWE-538, CWE-540
- NIST SSDF SP 800-218 PS.1, PS.3, PW.9, RV.2

These references guide engineering practice; following them does not constitute compliance or certification.
