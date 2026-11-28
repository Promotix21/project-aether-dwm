// Canonical baseline security controls; docs/SECURITY_CONTROLS.md is generated
// from this module. Per-project status, findings and last verified revision are
// Security Center state, never stored here.

export const SECURITY_CONTROL_REGISTRY_VERSION = 1;

export type SecurityProfile =
  | "php-laravel"
  | "js-ts"
  | "react-node"
  | "wordpress-woocommerce"
  | "shopify"
  | "multi-tenant-saas"
  | "android-kotlin"
  | "python"
  | "electron"
  | "docker-vps"
  | "ai-agents-mcp";

export interface SecurityControl {
  /** Stable identifier: `SC-01` … `SC-27`. */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** When the control applies to a project. */
  readonly applicability: ReadonlyArray<string>;
  readonly technology: Partial<Record<SecurityProfile, string>>;
  /** Steps that verify the control; each must produce evidence. */
  readonly verification: ReadonlyArray<string>;
  readonly skills: ReadonlyArray<string>;
  readonly tools: ReadonlyArray<string>;
  /** What a reviewer must see before the control can be marked verified. */
  readonly evidence: ReadonlyArray<string>;
  readonly references: ReadonlyArray<string>;
}

export const SECURITY_CONTROLS: ReadonlyArray<SecurityControl> = [
  {
    id: "SC-01",
    name: "Authentication",
    description:
      "Verify proper authentication, credential handling and authentication lifecycle management.",
    applicability: ["Any user, operator, service or API identity is authenticated."],
    technology: {
      "php-laravel":
        "Use the framework guard (Sanctum, Fortify, Breeze); never hand-roll session login.",
      "react-node": "Authenticate on the server; client state is never proof of identity.",
      "multi-tenant-saas": "Bind every session to one tenant and re-check it on tenant switch.",
      "ai-agents-mcp": "MCP endpoints require a bearer or OAuth identity; no anonymous tool calls.",
    },
    verification: [
      "Enumerate every entry point and confirm each requires an authenticated identity or is intentionally public.",
      "Exercise login, logout, session expiry, account lockout and re-authentication for sensitive actions.",
      "Confirm credentials are never logged, echoed or returned in responses.",
    ],
    skills: ["authentication-security", "secure-coding"],
    tools: ["Semgrep", "OWASP ZAP (authorized environments only)"],
    evidence: [
      "Route inventory with auth requirement per route",
      "Test results for the auth lifecycle",
    ],
    references: ["OWASP ASVS V2", "CWE-287", "NIST SP 800-63B"],
  },
  {
    id: "SC-02",
    name: "API Key Protection",
    description:
      "Prevent client-side secret exposure, committed credentials and unsafe API key storage.",
    applicability: ["The project uses any third-party API key, token or service credential."],
    technology: {
      "react-node":
        "Only intentionally public keys may use client env prefixes (VITE_, NEXT_PUBLIC_).",
      "android-kotlin": "Never ship server secrets in the APK; use a backend proxy.",
      electron: "Keep secrets in the main process or OS keychain, never in renderer bundles.",
    },
    verification: [
      "Search built client bundles and mobile artifacts for key patterns.",
      "Confirm keys are loaded from server-side configuration or a secret store.",
      "Confirm keys are scoped and restricted at the provider where supported.",
    ],
    skills: ["secrets-management", "frontend-security"],
    tools: ["Gitleaks", "Semgrep"],
    evidence: [
      "Redacted scanner output over source and build artifacts",
      "Key storage location per key",
    ],
    references: ["OWASP ASVS V14.3", "CWE-798", "CWE-312"],
  },
  {
    id: "SC-03",
    name: "Database Security",
    description: "Verify database permissions, sensitive-data protection and data isolation.",
    applicability: ["The project stores data in any database."],
    technology: {
      "multi-tenant-saas": "Tenant scoping is enforced in the data layer, not only in controllers.",
      "wordpress-woocommerce":
        "Use a dedicated least-privilege DB user and a non-default table prefix.",
      "docker-vps": "The database port is not exposed publicly.",
    },
    verification: [
      "List database users and confirm least privilege for the application account.",
      "Confirm sensitive columns are encrypted or hashed as appropriate.",
      "Attempt cross-tenant or cross-user reads in tests and confirm they fail.",
    ],
    skills: ["database-security", "multi-tenant-security"],
    tools: ["Semgrep", "Trivy (config)"],
    evidence: ["Grant listing for the application user", "Isolation test results"],
    references: ["OWASP ASVS V8", "CWE-284", "CWE-311"],
  },
  {
    id: "SC-04",
    name: "HTTPS",
    description: "Enforce appropriate encrypted transport, redirects and TLS configuration.",
    applicability: ["The project serves or consumes traffic over a network."],
    technology: {
      "docker-vps": "Terminate TLS with modern protocols only; redirect HTTP to HTTPS.",
      "android-kotlin": "Disallow cleartext traffic in the network security config.",
      shopify: "Webhook and app endpoints must be HTTPS.",
    },
    verification: [
      "Confirm HTTP requests redirect to HTTPS for every public host.",
      "Check TLS protocol and cipher configuration on deployed endpoints (authorized targets only).",
      "Confirm outbound clients do not disable certificate verification.",
    ],
    skills: ["infrastructure-security", "api-security"],
    tools: ["Trivy (config)", "Semgrep"],
    evidence: ["Redirect and TLS check output per host", "Absence of verification-disabling code"],
    references: ["OWASP ASVS V9", "CWE-319", "NIST SP 800-52"],
  },
  {
    id: "SC-05",
    name: "Password Hashing",
    description:
      "Use appropriate modern password-hashing mechanisms and safe password verification.",
    applicability: ["The project stores or verifies user passwords."],
    technology: {
      "php-laravel": "Use Hash::make (bcrypt/argon2id); never md5/sha1.",
      "react-node": "Use argon2id or bcrypt with a cost reviewed for current hardware.",
      python: "Use argon2-cffi, bcrypt or passlib with a modern scheme.",
    },
    verification: [
      "Locate every password write and confirm a slow adaptive hash is used.",
      "Confirm verification uses constant-time comparison through the library.",
      "Confirm legacy hashes are rehashed on login where migration is needed.",
    ],
    skills: ["authentication-security"],
    tools: ["Semgrep"],
    evidence: ["Code references for hash and verify paths", "Configured algorithm and cost"],
    references: ["OWASP Password Storage Cheat Sheet", "CWE-916", "NIST SP 800-63B §5.1.1"],
  },
  {
    id: "SC-06",
    name: "Server-Side Input Validation",
    description:
      "Validate forms and untrusted inputs on the server rather than relying exclusively on frontend validation.",
    applicability: [
      "The project accepts any external input (forms, APIs, webhooks, files, CLI, IPC).",
    ],
    technology: {
      "php-laravel": "Use Form Requests or Validator on every write route.",
      "react-node": "Validate with a schema (zod, Effect Schema) at the server boundary.",
      electron: "Validate every IPC payload in the main process.",
      "ai-agents-mcp": "Validate tool arguments against their schema before acting.",
    },
    verification: [
      "Map each input boundary to its server-side validator.",
      "Send malformed, oversized and type-confused payloads in tests and confirm rejection.",
    ],
    skills: ["secure-coding", "api-security"],
    tools: ["Semgrep"],
    evidence: ["Boundary-to-validator map", "Negative test results"],
    references: ["OWASP ASVS V5", "CWE-20"],
  },
  {
    id: "SC-07",
    name: "Cross-Site Scripting Prevention",
    description: "Verify output encoding, sanitization and safe rendering of untrusted content.",
    applicability: ["The project renders HTML or rich content that can include untrusted data."],
    technology: {
      "react-node": "Avoid dangerouslySetInnerHTML; sanitize with DOMPurify when unavoidable.",
      "php-laravel": "Use {{ }} escaping; audit every {!! !!}.",
      "wordpress-woocommerce": "Escape on output with esc_html/esc_attr/wp_kses.",
      electron: "Treat renderer XSS as code execution; enable contextIsolation and a strict CSP.",
    },
    verification: [
      "Inventory raw-HTML sinks and confirm each input is sanitized or trusted.",
      "Inject script payloads into each untrusted field in tests and confirm they render inert.",
    ],
    skills: ["frontend-security", "secure-coding"],
    tools: ["Semgrep"],
    evidence: ["Sink inventory", "Payload test results"],
    references: ["OWASP XSS Prevention Cheat Sheet", "CWE-79"],
  },
  {
    id: "SC-08",
    name: "Security Logging",
    description:
      "Record suspicious activity and security-sensitive events without exposing credentials or private information.",
    applicability: [
      "The project has authentication, authorization, payments or administrative actions.",
    ],
    technology: {
      "multi-tenant-saas": "Include tenant and actor IDs; never log personal data in clear.",
      "ai-agents-mcp": "Log tool invocations with redacted arguments.",
    },
    verification: [
      "Trigger failed logins, permission denials and admin actions and confirm log entries.",
      "Search logs for secrets, tokens and passwords and confirm none appear.",
      "Confirm log retention is bounded.",
    ],
    skills: ["security-audit", "incident-response"],
    tools: ["Gitleaks (over log samples)"],
    evidence: ["Sample redacted log entries per event type", "Retention configuration"],
    references: ["OWASP Logging Cheat Sheet", "CWE-532", "CWE-778"],
  },
  {
    id: "SC-09",
    name: "Administrative Route Protection",
    description:
      "Enforce server-side authentication and authorization for administrative routes and privileged operations.",
    applicability: ["The project has admin panels, internal tools or privileged operations."],
    technology: {
      "php-laravel": "Protect with middleware and policies, not hidden URLs.",
      "wordpress-woocommerce": "Check capabilities with current_user_can and verify nonces.",
      "multi-tenant-saas": "Separate platform-admin from tenant-admin roles.",
    },
    verification: [
      "List privileged routes and confirm authorization middleware on each.",
      "Call each as an unprivileged user in tests and confirm denial.",
    ],
    skills: ["authorization-security"],
    tools: ["Semgrep"],
    evidence: ["Privileged route list with guard", "Denial test results"],
    references: ["OWASP ASVS V4", "CWE-285", "CWE-862"],
  },
  {
    id: "SC-10",
    name: "Parameterized Database Queries",
    description:
      "Prevent SQL injection using parameterized queries or appropriate secure database abstractions.",
    applicability: ["The project issues database queries."],
    technology: {
      "php-laravel": "Audit DB::raw, whereRaw and orderByRaw with user input.",
      "wordpress-woocommerce": "Use $wpdb->prepare for every dynamic query.",
      python: "Never format SQL strings; pass parameters to the driver.",
    },
    verification: [
      "Find string-built queries and confirm none include untrusted input.",
      "Run injection payloads against query parameters in tests.",
    ],
    skills: ["database-security", "secure-coding"],
    tools: ["Semgrep", "Bandit"],
    evidence: ["Raw-query inventory", "Injection test results"],
    references: ["OWASP SQL Injection Prevention Cheat Sheet", "CWE-89"],
  },
  {
    id: "SC-11",
    name: "Environment Variable Security",
    description:
      "Review sensitive environment variables, deployment configuration and accidental secret exposure.",
    applicability: ["The project uses environment variables or deployment configuration."],
    technology: {
      "docker-vps": "Do not bake secrets into images; use runtime secrets.",
      "react-node": "Confirm build-time env injection exposes only public values.",
    },
    verification: [
      "Confirm .env files are ignored by git and absent from artifacts.",
      "Confirm debug or secret variables are not exposed through status or info endpoints.",
    ],
    skills: ["secrets-management", "infrastructure-security"],
    tools: ["Gitleaks", "Trivy (image)"],
    evidence: ["Ignore rules", "Artifact scan output"],
    references: ["OWASP ASVS V14.1", "CWE-526"],
  },
  {
    id: "SC-12",
    name: "Rate Limiting",
    description:
      "Protect authentication endpoints, public APIs and resource-intensive operations against abuse.",
    applicability: [
      "The project exposes login, signup, password reset, public APIs or expensive operations.",
    ],
    technology: {
      "php-laravel": "Use RateLimiter or throttle middleware per route group.",
      "react-node": "Rate-limit by account and IP; store counters server-side.",
      "ai-agents-mcp": "Bound tool-call rates and cost per session.",
    },
    verification: [
      "Exceed configured limits in tests and confirm throttling responses.",
      "Confirm limits cannot be bypassed by rotating trivially controlled headers.",
    ],
    skills: ["api-security"],
    tools: ["Semgrep"],
    evidence: ["Limit configuration per endpoint", "Throttle test results"],
    references: ["OWASP API Security Top 10 API4", "CWE-770", "CWE-307"],
  },
  {
    id: "SC-13",
    name: "CORS Restrictions",
    description:
      "Restrict cross-origin access appropriately and verify credential-sharing behavior.",
    applicability: ["The project serves an API to browsers."],
    technology: {
      "react-node": "Never combine a reflected or wildcard origin with credentials.",
    },
    verification: [
      "Read the CORS configuration and confirm an explicit origin allowlist.",
      "Send requests from a disallowed origin and confirm no credentialed access.",
    ],
    skills: ["api-security", "frontend-security"],
    tools: ["Semgrep"],
    evidence: ["CORS configuration", "Disallowed-origin test results"],
    references: ["OWASP ASVS V14.5", "CWE-942"],
  },
  {
    id: "SC-14",
    name: "Security Headers",
    description:
      "Configure applicable CSP, HSTS, framing restrictions and other relevant security headers.",
    applicability: ["The project serves web pages or a web view."],
    technology: {
      electron: "Set a restrictive CSP for every BrowserWindow.",
      shopify: "Embedded apps must set frame-ancestors for the shop domains.",
    },
    verification: [
      "Fetch representative pages and record CSP, HSTS, X-Content-Type-Options, frame restrictions and Referrer-Policy.",
    ],
    skills: ["frontend-security", "infrastructure-security"],
    tools: ["OWASP ZAP (authorized environments only)"],
    evidence: ["Header capture per page type"],
    references: ["OWASP Secure Headers Project", "CWE-1021"],
  },
  {
    id: "SC-15",
    name: "Secure Session Cookies",
    description:
      "Verify appropriate Secure, HttpOnly, SameSite, expiration and session lifecycle settings.",
    applicability: ["The project uses cookies for sessions or authentication."],
    technology: {
      "php-laravel": "Review config/session.php: secure, http_only, same_site, lifetime.",
    },
    verification: [
      "Capture Set-Cookie headers after login and confirm Secure, HttpOnly and SameSite.",
      "Confirm session rotation on login and invalidation on logout.",
    ],
    skills: ["authentication-security"],
    tools: ["OWASP ZAP (authorized environments only)"],
    evidence: ["Set-Cookie capture", "Session rotation test results"],
    references: ["OWASP Session Management Cheat Sheet", "CWE-614", "CWE-1004"],
  },
  {
    id: "SC-16",
    name: "CSRF Protection",
    description: "Implement cross-site request forgery protection wherever applicable.",
    applicability: ["The project performs state-changing requests authenticated by cookies."],
    technology: {
      "php-laravel": "Keep VerifyCsrfToken enabled; audit its exceptions.",
      "wordpress-woocommerce": "Verify nonces on every form and AJAX action.",
    },
    verification: [
      "Replay a state-changing request without the token in tests and confirm rejection.",
      "Review CSRF exemptions and confirm each is justified (for example signed webhooks).",
    ],
    skills: ["frontend-security", "api-security"],
    tools: ["Semgrep"],
    evidence: ["Exemption list with justification", "Token-less replay test results"],
    references: ["OWASP CSRF Prevention Cheat Sheet", "CWE-352"],
  },
  {
    id: "SC-17",
    name: "Secure Password Reset",
    description:
      "Use expiring, single-use reset tokens with appropriate invalidation and secure delivery.",
    applicability: ["The project offers password reset or account recovery."],
    technology: {},
    verification: [
      "Confirm tokens are random, stored hashed, expire, and are invalidated after use or password change.",
      "Confirm reset responses do not reveal whether an account exists.",
      "Confirm the reset endpoint is rate limited (SC-12).",
    ],
    skills: ["authentication-security"],
    tools: ["Semgrep"],
    evidence: [
      "Token lifecycle test results",
      "Response comparison for existing and missing accounts",
    ],
    references: ["OWASP Forgot Password Cheat Sheet", "CWE-640"],
  },
  {
    id: "SC-18",
    name: "Secure File Uploads",
    description:
      "Validate actual file content, permitted types, size, storage isolation and executable-file restrictions.",
    applicability: ["The project accepts file uploads."],
    technology: {
      "php-laravel": "Store outside the web root or on disk drivers that never execute PHP.",
      "wordpress-woocommerce": "Restrict upload_mimes and block executable extensions.",
    },
    verification: [
      "Upload files with spoofed extensions, oversized payloads and executable content in tests.",
      "Confirm stored files cannot be executed by the web server.",
    ],
    skills: ["secure-coding", "infrastructure-security"],
    tools: ["Semgrep"],
    evidence: ["Upload test results", "Storage location and server execution rules"],
    references: ["OWASP File Upload Cheat Sheet", "CWE-434"],
  },
  {
    id: "SC-19",
    name: "Server-Side Payment and Pricing Integrity",
    description:
      "Verify product prices, discounts, payment totals and other business-critical calculations using trusted server-side information.",
    applicability: ["The project takes payments, applies discounts or computes billable amounts."],
    technology: {
      "wordpress-woocommerce": "Never trust client-posted prices; recompute from the catalog.",
      shopify: "Verify webhook HMAC signatures before acting on order data.",
      "react-node":
        "Create Stripe sessions from server-side price IDs and verify webhook signatures.",
    },
    verification: [
      "Tamper with price, quantity and discount fields in tests and confirm server recomputation.",
      "Confirm payment webhooks verify signatures and are idempotent.",
    ],
    skills: ["payment-security"],
    tools: ["Semgrep"],
    evidence: ["Tamper test results", "Webhook verification code references"],
    references: ["OWASP Business Logic Security Cheat Sheet", "CWE-602", "CWE-345"],
  },
  {
    id: "SC-20",
    name: "Production Debug Protection",
    description:
      "Prevent production exposure of stack traces, debugging interfaces and unnecessary internal details.",
    applicability: ["The project is deployed to any non-development environment."],
    technology: {
      "php-laravel": "APP_DEBUG=false in production; remove Telescope/Debugbar exposure.",
      electron: "Disable devtools and remote debugging flags in production builds.",
    },
    verification: [
      "Trigger errors against a production-like build and confirm generic responses.",
      "Confirm debug routes and consoles are unreachable.",
    ],
    skills: ["release-readiness", "infrastructure-security"],
    tools: ["Semgrep"],
    evidence: ["Error response capture", "Production configuration values"],
    references: ["OWASP ASVS V7.4", "CWE-489", "CWE-209"],
  },
  {
    id: "SC-21",
    name: "Vulnerable Dependency Detection",
    description:
      "Identify vulnerable packages and implement verified remediation where appropriate.",
    applicability: ["The project has third-party dependencies."],
    technology: {
      "react-node": "npm/pnpm audit or OSV-Scanner against the lockfile.",
      "php-laravel": "composer audit.",
      python: "pip-audit or OSV-Scanner.",
      "docker-vps": "Scan base images with Trivy.",
    },
    verification: [
      "Run a lockfile-based scanner and record findings with affected versions.",
      "Confirm each remediation by rescanning and running the test suite.",
    ],
    skills: ["dependency-security"],
    tools: ["OSV-Scanner", "npm audit", "Composer audit", "Trivy"],
    evidence: ["Scanner output with revision", "Rescan after remediation"],
    references: ["OWASP Top 10 A06", "CWE-1104"],
  },
  {
    id: "SC-22",
    name: "Unnecessary Dependency Removal",
    description: "Identify unused dependencies and safely reduce unnecessary attack surface.",
    applicability: ["The project has third-party dependencies."],
    technology: {
      "js-ts": "Use knip or depcheck to find unused packages.",
    },
    verification: [
      "Run an unused-dependency analysis and confirm candidates with a search for imports.",
      "Remove confirmed candidates and confirm build and tests pass.",
    ],
    skills: ["dependency-security"],
    tools: ["knip"],
    evidence: ["Analysis output", "Build and test results after removal"],
    references: ["OWASP Top 10 A06", "CWE-1104"],
  },
  {
    id: "SC-23",
    name: "Exposed Sensitive Files",
    description:
      "Inspect public directories and deployment artifacts for exposed configuration, backups and sensitive files.",
    applicability: ["The project publishes a web root, static bundle or downloadable artifact."],
    technology: {
      "wordpress-woocommerce": "Check for wp-config backups, debug.log and exposed .git.",
      "docker-vps": "Confirm .git, .env and backup files are not served.",
    },
    verification: [
      "List files in public directories and artifacts and flag config, backup, VCS and key files.",
      "Request known sensitive paths on authorized environments and confirm denial.",
    ],
    skills: ["infrastructure-security", "release-readiness"],
    tools: ["Gitleaks", "Trivy (filesystem)"],
    evidence: ["Artifact file listing", "Sensitive-path request results"],
    references: ["OWASP WSTG-CONF-04", "CWE-538"],
  },
  {
    id: "SC-24",
    name: "Git History Secret Scanning",
    description: "Scan applicable Git history for accidentally committed credentials.",
    applicability: ["The project is a Git repository."],
    technology: {},
    verification: [
      "Run a history-wide secret scan and record redacted findings with commit references.",
    ],
    skills: ["secrets-management"],
    tools: ["Gitleaks"],
    evidence: ["Redacted scan report with scanned revision range"],
    references: ["CWE-798", "CWE-540"],
  },
  {
    id: "SC-25",
    name: "Compromised Credential Remediation",
    description:
      "Identify leaked credentials requiring revocation, replacement or other remediation. Credential rotation requires appropriate authorization.",
    applicability: [
      "Any secret was found in source, history, artifacts or logs (SC-02, SC-11, SC-23, SC-24).",
    ],
    technology: {},
    verification: [
      "List each exposed credential by type and location (redacted).",
      "Record the owner's authorization and the revocation or rotation outcome.",
      "Confirm the old credential no longer works.",
    ],
    skills: ["secrets-management", "incident-response"],
    tools: ["Gitleaks"],
    evidence: ["Redacted exposure list", "Rotation record with authorization"],
    references: ["NIST SP 800-61", "CWE-798"],
  },
  {
    id: "SC-26",
    name: "Comprehensive Security Review",
    description:
      "Conduct evidence-backed security reviews across applicable technology-specific security profiles.",
    applicability: ["Before a release or after significant security-relevant change."],
    technology: {
      "ai-agents-mcp":
        "Review prompt-injection resistance, tool permission boundaries and sandboxing.",
      electron: "Review IPC validation, contextIsolation, nodeIntegration and navigation guards.",
      "multi-tenant-saas": "Review tenant isolation on every data path.",
    },
    verification: [
      "Determine applicable profiles and controls for the project.",
      "Review each applicable control with evidence; record unverified controls explicitly.",
    ],
    skills: ["security-audit"],
    tools: ["Semgrep", "Gitleaks", "OSV-Scanner"],
    evidence: [
      "Review report listing each control as verified, failed or unverified with evidence",
    ],
    references: ["OWASP ASVS", "OWASP WSTG", "NIST SSDF SP 800-218"],
  },
  {
    id: "SC-27",
    name: "Security Testing and Reporting",
    description:
      "Test all remediations and produce reports identifying actual evidence, verified fixes, unresolved findings and untested controls.",
    applicability: ["Any remediation or release assessment."],
    technology: {},
    verification: [
      "Re-run the detecting check after each fix and attach the result.",
      "Publish a report separating verified fixes, unresolved findings and untested controls.",
    ],
    skills: ["security-audit", "release-readiness"],
    tools: ["All configured scanner adapters"],
    evidence: ["Before and after results per finding", "Final report with audited revision"],
    references: ["NIST SSDF SP 800-218 RV.2", "OWASP WSTG"],
  },
];

export function findSecurityControl(id: string): SecurityControl | undefined {
  return SECURITY_CONTROLS.find((control) => control.id === id);
}
