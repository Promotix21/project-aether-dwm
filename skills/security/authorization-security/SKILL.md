---
name: authorization-security
description: Enforce server-side authorization, object-level access checks and administrative route protection. Use when adding roles, permissions, admin panels, privileged operations, or any endpoint that reads or mutates another user's resources.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-09"
  activation-keywords: "authorization, permission, role, rbac, admin, policy, access control, privilege, idor, forbidden, capability, admin panel"
  activation-paths: "**/admin/**, **/policies/**, **/permissions/**, **/roles/**, **/guards/**, **/middleware/**"
  activation-dependencies: "spatie/laravel-permission, casl, @casl/ability, accesscontrol, casbin, django-guardian, cancan"
  permissions: "read"
---

# Authorization Security

Authorization decides what an authenticated identity may do. This skill ensures that every privileged operation and every object access is checked on the server, per request, against the acting identity, so that hidden URLs, client-side role flags or guessable IDs never act as access control.

## When this skill activates

Activate when a task adds or changes roles, permissions, policies, admin or internal tools, privileged operations (user management, billing, exports, impersonation), or endpoints that take an object identifier (`/orders/{id}`). Also activate on mentions of IDOR, broken access control or privilege escalation.

## Instructions

1. Inventory privileged routes and operations: admin panels, internal APIs, bulk exports, impersonation, role changes, settings, and background-job triggers. Controls: SC-09.
2. Deny by default. A route with no explicit authorization rule must be rejected, not allowed.
3. Enforce at the server in a single, reusable layer (middleware, policy, decorator, guard) rather than ad hoc `if` statements in each handler. Hiding a menu item or URL is not access control.
4. Check object-level access: for every handler that loads a record by ID, verify the actor owns or is permitted to access that record (scope the query by owner or call the policy). Prevent IDOR on read, update, delete and nested resources.
5. Check function-level access: separate roles for platform admin, tenant admin and ordinary users. Never derive privilege from request fields such as `role`, `is_admin`, or `user_id` in the body; prevent mass assignment of these fields.
6. Re-check authorization on state-changing actions at execution time, not only when rendering the form. Require re-authentication for high-risk actions.
7. Use least privilege for service accounts, API tokens and database users; give tokens explicit scopes and check the scope per endpoint.
8. Log authorization denials and privileged actions with actor, action, target and result, without secrets (see SC-08 logging).
9. Make privilege changes take effect immediately: revoke sessions or refresh role claims when roles change.

Technology notes:

- PHP/Laravel: route middleware (`can:`, `auth`), Policies via `$this->authorize()`, `$fillable`/`$guarded` against mass assignment; scope with `$request->user()->orders()->findOrFail($id)`.
- JS/TS/React/Node: central authorization middleware; never trust a role decoded on the client; do ownership checks in the data layer.
- WordPress/WooCommerce: `current_user_can()` with a specific capability plus `check_admin_referer()`/`wp_verify_nonce()`; register `permission_callback` on every REST route (never `__return_true` for private data).
- Python: Django permissions/`UserPassesTestMixin`, FastAPI dependencies that enforce scopes.
- Shopify: verify the session token or OAuth scopes server-side; check the shop domain matches the resource.
- Multi-tenant SaaS: combine with multi-tenant-security so tenant scoping is enforced in the data layer.
- MCP: authorize each tool call against the caller's identity and scopes.

## Verification

1. Generate the privileged-route list with the guard per route (`php artisan route:list --json`, framework router dump, or grep) and attach it.
2. For each privileged route write a test that calls it as an anonymous user, as a low-privilege user and as a user in another tenant; assert 401/403/404 as appropriate.
3. For each ID-taking route write an IDOR test: user A requests user B's object by ID for read, update and delete; assert denial.
4. Mass assignment test: submit `role=admin` or `is_admin=1` in a profile update and assert it is ignored.
5. Run `semgrep --config auto --json --output semgrep-authz.json .` and review missing-authorization findings; note that scanners miss logic flaws so tests are required.
6. Confirm REST permission callbacks and policy registrations by grep (`grep -rn "permission_callback" .`, `grep -rn "Gate::" app`).

## Acceptance criteria

- [ ] Every privileged route has an explicit server-side guard.
- [ ] Default is deny for unmapped routes and permissions.
- [ ] Object-level checks exist wherever an ID is accepted.
- [ ] Role and ownership fields cannot be mass assigned or taken from client input.
- [ ] Denial tests pass for anonymous, low-privilege and cross-tenant actors.
- [ ] Denials and privileged actions are logged without secrets.

## Evidence to record

- Privileged route list with guard names.
- Denial and IDOR test results (test names and output).
- Policy or middleware code references.
- Scanner output and triage notes.
- Controls addressed: SC-09.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact tokens and session identifiers in evidence.
- Never run active access-control probing against environments that are not explicitly authorized.
- Never rely on hidden URLs, obscured IDs, client-side checks or UI state as authorization.
- Never accept role, tenant or owner identifiers from the request body as truth.
- Never grant broad wildcard scopes to tokens for convenience.

## References

- OWASP ASVS V4 (Access Control)
- OWASP Top 10 A01 Broken Access Control; OWASP API Security Top 10 API1 (BOLA), API3, API5 (BFLA)
- CWE-285, CWE-862, CWE-863, CWE-639, CWE-915
- NIST SP 800-53 AC family (guidance only)

These references guide engineering practice; following them does not constitute compliance or certification.
