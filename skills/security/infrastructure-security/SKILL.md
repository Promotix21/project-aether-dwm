---
name: infrastructure-security
description: Harden servers, containers, TLS, headers, uploads and deployed artifacts, and keep sensitive files and debug interfaces off the public web. Use when editing Docker, reverse proxy, VPS, CI deploy, or web server configuration.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-04, SC-11, SC-14, SC-18, SC-20, SC-23"
  activation-keywords: "docker, dockerfile, docker-compose, nginx, apache, caddy, vps, tls, ssl, certificate, hsts, firewall, ssh, htaccess, web root, public_html, reverse proxy, kubernetes"
  activation-paths: "**/Dockerfile*, **/docker-compose*, **/nginx*, **/*.conf, **/.htaccess, **/.github/workflows/**, **/terraform/**, **/k8s/**, **/deploy/**"
  activation-dependencies: "docker, docker-compose, helm, terraform, pm2, certbot, ansible"
  permissions: "read"
---

# Infrastructure Security

Misconfigured infrastructure undoes good application code. This skill hardens transport (TLS), HTTP headers at the proxy, container and VPS configuration, upload storage, environment handling, and what is published in web roots and deployment artifacts.

## When this skill activates

Activate when a task edits Dockerfiles, compose files, reverse proxy or web server configs, TLS/certificate setup, firewall and SSH settings, CI/CD deploy steps, upload storage locations, or when determining what files are served publicly from `public/`, `public_html/`, `dist/` or a release archive.

## Instructions

1. Map the topology: hosts, public ports, reverse proxy, app processes, database, file storage, and which directory is the web root. Verify, do not assume. Controls: SC-23.
2. TLS: terminate with TLS 1.2+ (prefer 1.3), disable legacy protocols and weak ciphers, redirect HTTP to HTTPS, enable HSTS once HTTPS is stable, and automate certificate renewal. Controls: SC-04.
3. Headers at the proxy as defense in depth: CSP (app-specific), `X-Content-Type-Options`, `Referrer-Policy`, frame restrictions, `Permissions-Policy`; remove `Server` and `X-Powered-By` version banners. Controls: SC-14.
4. Containers: run as a non-root user, use minimal pinned base images, drop capabilities, read-only root filesystem where possible, no `--privileged`, no Docker socket mounts, and no secrets in layers or build args. Controls: SC-11.
5. Environment: inject secrets at runtime, keep `.env` out of images and web roots, and make sure status, info or health endpoints do not print environment values (see secrets-management).
6. Network: publish only needed ports; keep databases, Redis and admin consoles on private networks; firewall default deny; SSH key-only, no root login, optional fail2ban.
7. Uploads: store outside the web root or on a storage disk that never executes code; deny script execution in upload directories (for example nginx `location /uploads { ... }` without PHP handler, or `php_flag engine off`). Controls: SC-18.
8. Production debug protection: `APP_DEBUG=false`, `NODE_ENV=production`, no Telescope/Debugbar/phpinfo/Adminer/Swagger UI/profilers publicly exposed; generic error pages. Controls: SC-20.
9. Sensitive files: ensure `.git`, `.env`, backups (`*.bak`, `*.sql`, `*.zip`), `debug.log`, `composer.json`/`composer.lock` where undesired, source maps and private keys are not in the web root or release artifact, and are denied by server rules. Controls: SC-23.
10. CI/CD: least-privilege deploy credentials, pinned actions, no secrets echoed, and deploys from a verified source and target (no blind rsync of a whole repo into a doc root).

Technology notes:

- PHP/Laravel: document root must be `public/`; deny `.env`, `storage`, `vendor` from web access; `php artisan config:cache`.
- WordPress/WooCommerce: block `wp-config.php` backups, `xmlrpc.php` if unused, directory listing, PHP execution under `wp-content/uploads`; disable `WP_DEBUG_DISPLAY`.
- Docker/VPS: Compose `ports` only for the proxy; `docker compose config` to review; `ufw status`; `sshd -T`.
- JS/Node: run behind a proxy, as non-root, with `NODE_ENV=production`; PM2 logs outside web root.
- MCP: bind local MCP servers to loopback and require auth for remote exposure.

## Verification

1. `trivy config .` for Dockerfile, Compose, Terraform and Kubernetes misconfigurations; `trivy image --format json <image>` for image findings.
2. `trivy fs --scanners secret,misconfig .` and `gitleaks detect --no-git -v --redact` over the release artifact directory.
3. Artifact listing: `find <artifact-or-public-dir> -type f \( -name ".env*" -o -name "*.bak" -o -name "*.sql" -o -name "*.pem" -o -name "*.map" -o -name "debug.log" \) -print` and `ls -la <dir> | grep "^\."`; record flagged files.
4. Authorized hosts only: `curl -sI https://<host>/.env`, `/.git/config`, `/phpinfo.php`, `/backup.zip` and confirm 403/404; `curl -sI http://<host>` shows a redirect to HTTPS; `curl -sI https://<host>` shows headers.
5. TLS check on an authorized host: `openssl s_client -connect <host>:443 -tls1_1` should fail; or `testssl.sh <host>` if installed and authorized.
6. Confirm uploads do not execute: place a harmless `.txt` marker renamed `.php` in a test upload dir and assert it is not interpreted.
7. `docker compose config | grep -nE "ports|privileged|docker.sock|user:"` and attach.

## Acceptance criteria

- [ ] HTTP redirects to HTTPS; only modern TLS enabled; certificates auto-renew.
- [ ] Security headers present on every public host.
- [ ] Containers run non-root without secrets in layers; only required ports published.
- [ ] Upload paths cannot execute code.
- [ ] Debug modes and consoles are off or unreachable in production.
- [ ] Release artifacts and web roots contain no config, backups, VCS data or keys.

## Evidence to record

- Topology map (hosts, ports, web root, deploy source and target).
- Trivy and Gitleaks outputs with revision; artifact file listing.
- Header, redirect and sensitive-path request results per authorized host.
- Production configuration values showing debug disabled.
- Controls addressed: SC-04, SC-11, SC-14, SC-18, SC-20, SC-23.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact keys, passwords and tokens found in configs.
- Never run active scanning (port scans, ZAP, nikto, TLS probes) against hosts that are not explicitly authorized.
- Never deploy by syncing a whole repository into a web root or use `--delete` without verified scope.
- Never expose databases, Docker sockets or admin consoles to the public internet.
- Never disable certificate verification to make a deploy succeed.

## References

- OWASP ASVS V9, V14 (Configuration); OWASP Docker Security and Secure Headers cheat sheets; OWASP WSTG-CONF
- OWASP Top 10 A05 Security Misconfiguration
- CWE-16, CWE-209, CWE-319, CWE-434, CWE-489, CWE-538, CWE-1021
- NIST SP 800-52, CIS Benchmarks (guidance only), NIST SP 800-190 container security

These references guide engineering practice; following them does not constitute compliance or certification.
