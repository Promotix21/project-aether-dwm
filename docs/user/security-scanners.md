# Security scanners

Aether's Security Center runs built-in checks (secret patterns, sensitive tracked files, npm/pnpm and Composer audit) and three optional open-source scanners. Install them once per machine; Aether finds them on `PATH`, `~/.local/bin` or `~/go/bin`. Everything runs locally and free. Nothing is uploaded to a scanning platform.

| Scanner     | Version used | License    | What it checks                       | Network                                                                                                  |
| ----------- | ------------ | ---------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Gitleaks    | 8.30.1       | MIT        | Secrets anywhere in git history      | None                                                                                                     |
| OSV-Scanner | 2.7.1        | Apache-2.0 | Lockfile dependencies vs. known CVEs | Sends package names and versions (never source) to the free osv.dev API                                  |
| Semgrep     | 1.187.0      | LGPL-2.1+  | Static analysis, `p/default` rules   | Downloads the rule pack from the Semgrep registry. Metrics are off and no code is sent. No login needed. |

## Install (Linux x86-64, user-local)

```sh
mkdir -p ~/.local/bin && cd "$(mktemp -d)"
# Gitleaks: verify against the release's checksum file
gh release download v8.30.1 -R gitleaks/gitleaks -p 'gitleaks_8.30.1_linux_x64.tar.gz' -p 'gitleaks_8.30.1_checksums.txt'
grep linux_x64.tar.gz gitleaks_8.30.1_checksums.txt | sha256sum -c -
tar -xzf gitleaks_8.30.1_linux_x64.tar.gz gitleaks && install -m 755 gitleaks ~/.local/bin/
# OSV-Scanner
gh release download v2.7.1 -R google/osv-scanner -p osv-scanner_linux_amd64 -p osv-scanner_SHA256SUMS
grep ' osv-scanner_linux_amd64$' osv-scanner_SHA256SUMS | sha256sum -c -
install -m 755 osv-scanner_linux_amd64 ~/.local/bin/osv-scanner
# Semgrep from PyPI in an isolated venv
pipx install 'semgrep==1.187.0'
```

Without `gh`, download the same files from each project's GitHub releases page. Check the result with `gitleaks version`, `osv-scanner --version` and `semgrep --version`, then open **Aether → Security** and select **Scan**. Each scanner should show its version instead of "not installed".

## Reading results

- Values that look like secrets are redacted before they are stored. Gitleaks runs with `--redact`, and its temporary report is deleted after parsing.
- When two scanners report the same advisory (for example npm audit and OSV-Scanner), the Security Center keeps one finding and lists both sources.
- To mark a finding a false positive or an accepted risk, you must give a reason. The classification applies to that finding only, survives rescans and never turns detection off.
- Scanners can fail a control. Only a recorded human review verifies one.
