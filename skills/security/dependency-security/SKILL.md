---
name: dependency-security
description: Detect vulnerable and unnecessary third-party dependencies, remediate them with verification, and keep supply-chain exposure small. Use when adding, upgrading or auditing packages, lockfiles, base images or CI actions.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-21, SC-22"
  activation-keywords: "dependency, dependencies, vulnerability, cve, npm audit, composer audit, pip-audit, lockfile, outdated package, supply chain, upgrade package, unused dependency"
  activation-paths: "**/package.json, **/package-lock.json, **/pnpm-lock.yaml, **/yarn.lock, **/composer.json, **/composer.lock, **/requirements*.txt, **/pyproject.toml, **/build.gradle*, **/Dockerfile*"
  activation-dependencies: "knip, depcheck, npm-check, renovate, dependabot, snyk, pip-audit, safety"
  permissions: "read"
---

# Dependency Security

Third-party code is part of your attack surface. This skill finds known-vulnerable packages from lockfiles, drives verified remediation, prunes unused packages to reduce surface, and applies sensible hygiene when adding new dependencies.

## When this skill activates

Activate when a task adds, removes, upgrades or pins a package; edits a manifest or lockfile; reviews base images or CI action versions; responds to a CVE or advisory; or performs a dependency audit before release.

## Instructions

1. Identify ecosystems and lockfiles in the repository (npm/pnpm/yarn, composer, pip/poetry, Gradle, Go, container base images). Scan from the lockfile so transitive dependencies are included. Controls: SC-21.
2. Run the appropriate scanner(s) and record findings with package, installed version, fixed version, advisory ID and severity. Separate production from dev-only dependencies when assessing risk.
3. Remediate in order of risk: upgrade to the fixed version within the same major where possible, then major upgrades with changelog review, then overrides/resolutions for transitive packages, and only last resort replacement or documented risk acceptance. Never `--force` blindly.
4. After each remediation, re-run the scanner and the project's test suite and build; attach both results. Controls: SC-21.
5. Detect unused dependencies with `knip` or `depcheck` (JS/TS), `composer-unused` (PHP), `deptry` (Python). Confirm each candidate by searching for imports, dynamic requires, config references and scripts before removal. Controls: SC-22.
6. Remove confirmed unused packages in a separate commit-sized change, then rebuild and test.
7. Before adding a package, check maintenance status, downloads, license, install scripts, and whether the standard library or an existing dependency already covers the need. Prefer pinned versions and committed lockfiles; use `npm ci`/`composer install --no-dev` in CI and production.
8. Defend against typosquatting and dependency confusion: verify package names, use scoped registries, and review postinstall scripts of new packages.
9. Keep base images and CI actions current; pin actions by commit SHA and images by digest where practical; scan images with Trivy.
10. Enable automated update tooling (Dependabot or Renovate) with required test checks.

Technology notes:

- JS/TS/React/Node: `npm audit --json`, `pnpm audit --json`, `osv-scanner`; use `overrides`/`resolutions` for transitive fixes; avoid unmaintained packages.
- PHP/Laravel and WordPress/WooCommerce: `composer audit --format=json`; for WordPress review plugin and theme versions against advisories (WPScan database is a source; do not run active scans without authorization).
- Python: `pip-audit -r requirements.txt` or `osv-scanner`; hash-pinned requirements where feasible.
- Android/Kotlin: review `build.gradle` versions with the OSV database and Gradle dependency locking; remove unused SDKs.
- Electron: keep Electron itself current; renderer dependencies are high risk.
- Docker/VPS: `trivy image <image>`; rebuild regularly for base image patches.
- MCP: third-party MCP servers are dependencies; review and pin them.

## Verification

1. `npm audit --json > npm-audit.json` (or `pnpm audit --json`).
2. `composer audit --format=json > composer-audit.json` where `composer.lock` exists.
3. `osv-scanner --format json -r . > osv.json` for a cross-ecosystem view.
4. `pip-audit -f json -o pip-audit.json` for Python projects; `trivy image --format json -o trivy.json <image>` for containers.
5. Unused analysis: `npx knip --reporter json` or `npx depcheck --json`; list candidates and the import-search confirmation.
6. After changes: rescan, run the full test suite and build, and attach before and after counts per severity.
7. Record the commands that did not run (for example tool not installed or no lockfile) as unverified rather than clean.

## Acceptance criteria

- [ ] A lockfile-based scan was run for each ecosystem and findings are recorded with versions.
- [ ] Critical and high production vulnerabilities are fixed or have a documented, owner-approved exception.
- [ ] Every remediation was re-scanned and tests and build pass.
- [ ] Unused dependencies were confirmed by import search before removal.
- [ ] New dependencies were reviewed for maintenance, license and install scripts.
- [ ] Lockfiles are committed and CI uses reproducible installs.

## Evidence to record

- Scanner outputs with audited revision (git SHA) and tool versions.
- Remediation table: package, from, to, advisory, rescan result.
- Unused-dependency analysis output and removal confirmation.
- Test and build results after changes.
- Controls addressed: SC-21, SC-22.

## Never

- Never claim a check passed if it did not run; a missing scanner is "unverified", not "clean".
- Never print or store raw secrets such as private registry tokens from `.npmrc` or `auth.json`; redact them.
- Never run active scanning against environments that are not explicitly authorized; dependency scans are local and read-only.
- Never run `npm audit fix --force` or bulk major upgrades without reviewing breaking changes and running tests.
- Never delete a dependency without confirming it is unused, including dynamic and config-based usage.
- Never suppress advisories without a written justification and expiry.

## References

- OWASP Top 10 A06 Vulnerable and Outdated Components, A08 Software and Data Integrity Failures
- OWASP ASVS V14.2 (Dependency); OWASP Dependency-Check and Software Component Verification Standard
- CWE-1104, CWE-1357, CWE-829
- NIST SSDF SP 800-218 PW.4, PS.3

These references guide engineering practice; following them does not constitute compliance or certification.
