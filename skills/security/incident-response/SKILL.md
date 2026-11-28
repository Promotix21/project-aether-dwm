---
name: incident-response
description: Guide triage, containment, credential remediation and post-incident review when a security event or leaked secret is suspected. Use when a credential is exposed, suspicious activity is detected, or a breach is reported.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-08, SC-25"
  activation-keywords: "incident, breach, compromised, leaked secret, leaked key, exposed credential, rotate credentials, revoke token, suspicious activity, unauthorized access, post-mortem, containment"
  activation-paths: "**/docs/security/**, **/runbooks/**, **/incident*, **/*postmortem*, **/logs/**, **/audit/**"
  activation-dependencies: ""
  permissions: "read"
---

# Incident Response

When something goes wrong (a committed API key, suspicious logins, unexpected data access), speed matters but so do authorization and evidence. This skill provides a disciplined flow: confirm and scope the event, contain it, remediate compromised credentials with the owner's approval, preserve evidence, and learn from it. The agent supports the response; humans decide on rotation, notification and disclosure.

## When this skill activates

Activate when a scanner or person reports an exposed secret, a credential appears in logs or history, unusual authentication or data access is observed, a dependency or host compromise is suspected, or a post-incident review is requested. Also activate when a control from the registry (SC-02, SC-11, SC-23 or SC-24) produces a secret finding that needs remediation.

## Instructions

1. Open an incident record: time detected, reporter, affected systems, current status, and an owner. Keep the record free of raw secrets and unnecessary personal data. Controls: SC-25.
2. Confirm and classify: is this real, what asset or credential, what privileges, where exposed (source, history, artifact, log, public repo, client bundle), and for how long. Estimate exposure window from commit and release dates.
3. Contain first, with authorization: restrict access, disable the affected key or account, take a service offline only if the owner agrees, and block exfiltration paths. Prefer reversible actions. Do not delete evidence.
4. Credential remediation: list each exposed credential by type and redacted location; the owner authorizes rotation; rotate or revoke at the provider, deploy the replacement to consumers, then verify the old credential is rejected (record only the status code). Rotation requires appropriate authorization; do not do it unilaterally. Controls: SC-25.
5. Scope impact: use provider audit logs, application logs and access logs to determine whether the credential was used by anyone else; check for new users, tokens, webhooks, scheduled jobs, deploy keys and persistence mechanisms.
6. Preserve evidence: copy relevant logs and scan reports to a restricted location with checksums; record commands and timestamps; avoid altering systems before capture where feasible.
7. Eradicate and recover: remove the secret from source (and history only with explicit approval, noting that rotation, not rewriting, is the fix), patch the root cause (see secrets-management, authentication-security, authorization-security), rebuild from a known good revision, and restore service with monitoring.
8. Improve detection: add or tune logging for failed logins, permission denials, admin actions and key usage without logging secrets; set alerts and bounded retention. Controls: SC-08.
9. Communicate: provide the owner a factual summary with confirmed facts, unknowns and next steps. Notification to users or regulators is a human or legal decision; do not assert legal conclusions.
10. Post-incident review (blameless): timeline, root cause, what worked, what failed, and tracked follow-up actions with owners; add regression tests and CI scans (pre-commit secret scan).

Technology notes:

- PHP/Laravel: check `storage/logs`, rotate `APP_KEY` only with a plan (it invalidates sessions and encrypted data), revoke Sanctum tokens.
- JS/TS/React/Node: revoke tokens and invalidate sessions; rebuild bundles after removing exposed keys; review npm publish tokens.
- WordPress/WooCommerce: reset salts in `wp-config.php`, force password resets, review admin users, plugins and `wp_options` for injected code.
- Shopify: rotate API secret and webhook secret, review installed apps and staff accounts.
- Python/Docker/VPS: rotate SSH keys, review `authorized_keys`, cron, systemd units and containers for persistence.
- AI agents/MCP: revoke tool credentials, review tool-call logs for unauthorized actions.
- Android/Electron: a secret in a shipped build is exposed permanently; rotate and ship a new build.

## Verification

1. Redacted exposure inventory: `gitleaks detect -v --redact --report-format json --report-path gitleaks-incident.json` and `gitleaks detect --no-git -v --redact` over artifacts; record counts and locations, never values.
2. Log review for misuse with bounded queries, for example `grep -E "<redacted-key-id>" access.log | wc -l` and failed-login counts per time window; attach summarized results.
3. After rotation, confirm the old credential is rejected using an authorized, non-destructive call and record the status code and timestamp.
4. Rescan after remediation and attach the clean or residual report.
5. Add a regression test or CI check (secret scan, rate-limit or authorization test) that would have caught the cause.
6. Verify logs now contain events for the incident class and contain no secrets: trigger the event in a test environment and inspect redacted output.

## Acceptance criteria

- [ ] Incident record exists with owner, timeline and status.
- [ ] Every exposed credential is listed (redacted), authorized for rotation, rotated and verified dead.
- [ ] Usage during the exposure window was reviewed and findings recorded.
- [ ] Evidence is preserved with checksums in a restricted location.
- [ ] Root cause is fixed and a regression check exists.
- [ ] Logging and alerting improvements are in place without secrets in logs.
- [ ] A blameless review with tracked follow-ups is completed.

## Evidence to record

- Redacted exposure list (type, location, commit or artifact reference).
- Rotation record with authorizer, time and old-credential rejection proof.
- Log review summary and rescan report with revision.
- Timeline and post-incident actions.
- Controls addressed: SC-08, SC-25.

## Never

- Never claim a check passed if it did not run; unknown exposure scope stays "unknown".
- Never print or store raw secrets in the incident record, chat or reports; redact them.
- Never rotate, revoke, delete or rewrite history without the owner's authorization, and never use a leaked credential to test its validity against systems you are not authorized to access.
- Never run active scanning or offensive testing against environments that are not explicitly authorized.
- Never destroy or alter evidence before it is captured.
- Never assert legal, regulatory or compliance conclusions; escalate notification questions to humans.

## References

- NIST SP 800-61 Rev. 2 and Rev. 3 (incident handling); NIST SP 800-92 (log management)
- OWASP Logging Cheat Sheet; OWASP Incident Response guidance; OWASP ASVS V7 (Error Handling and Logging)
- CWE-798, CWE-532, CWE-778, CWE-540
- NIST SSDF SP 800-218 RV.1, RV.3

These references guide engineering practice; following them does not constitute compliance or certification.
