---
name: security-audit
description: Run an evidence-backed security review across the applicable control profiles and produce a report separating verified, failed and unverified controls. Use when asked to audit, review security posture, or assess a codebase against the Aether control registry.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-08, SC-26, SC-27"
  activation-keywords: "security audit, security review, security assessment, pentest report, vulnerability assessment, threat model, audit the code, control review, security posture, semgrep, gitleaks"
  activation-paths: "**/SECURITY.md, **/docs/security/**, **/.semgrep*, **/.gitleaks*, **/security/**"
  activation-dependencies: "semgrep, gitleaks, osv-scanner, trivy, bandit, eslint-plugin-security"
  permissions: "read, run-scanners"
---

# Security Audit

A security audit is a structured, evidence-backed review of a project against the Aether control registry (SC-01 to SC-27). The output is a report that states, per control, whether it is verified, failed, not applicable or unverified, with the evidence for each, so no one mistakes absence of findings for absence of risk.

## When this skill activates

Activate when the user or a workflow asks for a security audit, review, assessment or posture check; after a significant security-relevant change; when preparing findings for the Security Center; or when a remediation needs re-testing and reporting. Use release-readiness for go/no-go decisions on a specific release.

## Instructions

1. Fix the scope and revision: record the repository, git SHA, branch, environment (local, staging) and what is out of scope. Only audit what you are authorized to assess. Controls: SC-26.
2. Discover the technology profiles (php-laravel, js-ts, react-node, wordpress-woocommerce, shopify, multi-tenant-saas, android-kotlin, python, electron, docker-vps, ai-agents-mcp) from manifests and files, and list applicable controls using each control's applicability text.
3. Run the baseline scanners that exist locally, read-only: `gitleaks`, `semgrep`, `osv-scanner`, `trivy config/fs`, `npm audit`, `composer audit`, `pip-audit`, `bandit`. Record tool version, command, exit status and output path. If a tool is missing, mark the dependent controls unverified.
4. Review each applicable control by its verification steps: read the code and config, run the targeted tests, and attach concrete evidence (file and line, command output, test result). Delegate to the specialized skills (authentication-security, authorization-security, api-security, database-security, secrets-management, and so on) for depth.
5. Triage scanner output: separate true positives, false positives (with reasoning), and needs-manual-review. Scanner silence is not proof; logic flaws (authorization, tenant isolation, pricing) need tests and reading.
6. Rate each finding with severity (critical, high, medium, low, info), likelihood, affected control IDs, CWE, location, reproduction steps that are safe, and a recommended fix. Do not fabricate CVSS scores; state the rationale.
7. Check logging and detection: failed logins, denials and admin actions are logged without secrets; retention is bounded. Controls: SC-08.
8. Validate remediations: re-run the detecting check after each fix and attach before and after results. Controls: SC-27.
9. Write the report with: scope and revision, methodology, controls table (verified, failed, not applicable, unverified), findings, verified fixes, unresolved findings, untested controls, and limitations.
10. Escalate exposed secrets to incident-response; do not rotate or revoke credentials without owner authorization.

Technology notes:

- PHP/Laravel: `composer audit`, `php artisan route:list`, check `APP_DEBUG`, policies and `$except` lists.
- JS/TS/React/Node: `npm audit --json`, Semgrep `p/typescript`, inspect built bundles.
- WordPress/WooCommerce: audit custom plugins and themes with nonce, capability and `$wpdb->prepare` checks; do not actively scan production.
- Python: `bandit -r .`, `pip-audit`.
- Android/Kotlin and Electron: manifest and `webPreferences` review; use mobile-security and desktop-security.
- Docker/VPS: `trivy config .`, `trivy image`.
- AI agents/MCP: tool inventory, injection tests; use ai-agent-security.

## Verification

1. `gitleaks detect --no-git -v --redact --report-format json --report-path gitleaks.json` and, for history, `gitleaks detect -v --redact --report-path gitleaks-history.json`.
2. `semgrep --config auto --json --output semgrep.json .`
3. `osv-scanner --format json -r . > osv.json`; plus `npm audit --json`, `composer audit --format=json`, `pip-audit -f json` where applicable.
4. `trivy config --format json -o trivy-config.json .` and `trivy fs --scanners vuln,secret,misconfig --format json -o trivy-fs.json .`
5. Record `git rev-parse HEAD` and `git status --porcelain` so the audited revision and any uncommitted changes are explicit.
6. For each finding, include a minimal safe reproduction (test or command) and the fix verification result.
7. Compute coverage: number of applicable controls, and counts verified, failed, unverified, not applicable.

## Acceptance criteria

- [ ] Scope, authorization, revision and tool versions are recorded.
- [ ] Every applicable control is classified verified, failed, not applicable or unverified, with evidence for each classification.
- [ ] All scanner outputs are attached and triaged, including false-positive reasoning.
- [ ] Each finding has severity, controls, CWE, location, safe reproduction and fix guidance.
- [ ] Verified fixes show before and after evidence; unresolved and untested items are listed explicitly.
- [ ] The report contains no raw secrets.

## Evidence to record

- Scanner reports with tool versions and the audited git SHA.
- Controls table with status and evidence references.
- Findings list with before and after results for fixed items.
- Limitations and unverified controls with reasons.
- Controls addressed: SC-08, SC-26, SC-27.

## Never

- Never claim a check passed if it did not run; unrun or failed tools mean the control is unverified.
- Never print or store raw secrets; redact scanner matches in reports and evidence.
- Never run active scanning (ZAP, nmap, exploit attempts, load tests) against environments that are not explicitly authorized in writing.
- Never mark a control verified from scanner silence alone or from another agent's summary without checking evidence.
- Never state that the project is compliant, certified or "secure"; report only observed evidence.
- Never apply fixes during an audit without being asked; report them.

## References

- OWASP ASVS, OWASP Web Security Testing Guide (WSTG), OWASP Top 10, OWASP API Security Top 10, OWASP MASVS, OWASP Top 10 for LLM Applications
- CWE Top 25 and the specific CWE IDs per finding
- NIST SSDF SP 800-218 (PW.7, PW.8, RV.1, RV.2), NIST SP 800-115 technical testing guide
- OWASP Logging Cheat Sheet (CWE-532, CWE-778)

These references guide engineering practice; following them does not constitute compliance or certification.
