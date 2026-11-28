---
name: multi-tenant-security
description: Enforce tenant isolation in the data layer, sessions, caches, queues, files and logs of multi-tenant SaaS. Use when code scopes data by tenant, organization, workspace or team, or adds cross-tenant features.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-01, SC-03, SC-08, SC-09, SC-26"
  activation-keywords: "tenant, multi-tenant, organization, workspace isolation, team_id, tenant_id, org_id, cross-tenant, row level security, tenant switch"
  activation-paths: "**/tenant*/**, **/*tenant*, **/organizations/**, **/workspaces/**, **/teams/**, **/scopes/**, **/migrations/**"
  activation-dependencies: "spatie/laravel-multitenancy, stancl/tenancy, tenancy/tenancy, django-tenants, django-tenant-schemas, @clerk/nextjs, @workos-inc/node, prisma"
  permissions: "read"
---

# Multi-Tenant Security

In a multi-tenant system, one tenant reading or writing another tenant's data is a critical breach. This skill makes tenant scoping a property of the data layer and request context, covering database rows, caches, queues, files, search indexes, background jobs and logs, not only controllers.

## When this skill activates

Activate when a task adds or changes models, queries, migrations, cache keys, jobs, file paths, search indexes, exports, or webhooks in a system that serves several tenants (organizations, workspaces, teams, accounts), when tenant switching or invitations are added, or when a platform admin role is introduced.

## Instructions

1. Define the tenant boundary and the tenant identifier (`tenant_id`, `org_id`, `team_id`). Derive the current tenant from the authenticated session or token on the server, never from a request parameter or header the client controls. Controls: SC-01.
2. Enforce scoping in the data layer: global query scopes, repository methods that require a tenant argument, PostgreSQL row-level security with `SET app.tenant_id`, or schema-per-tenant. Missing scope must fail closed. Controls: SC-03.
3. Add `tenant_id NOT NULL` and composite indexes or foreign keys to every tenant-owned table; use composite uniqueness (`UNIQUE (tenant_id, slug)`) so tenants cannot collide or probe each other.
4. Bind sessions to one tenant; re-check membership and permissions when the user switches tenant and invalidate cached claims.
5. Separate roles: platform administrator versus tenant administrator versus member. Platform-admin operations must be distinct routes with explicit guards and audit logging. Controls: SC-09.
6. Scope every side channel by tenant: cache keys (`tenant:{id}:...`), queue payloads (carry tenant ID and re-establish context in the worker), file storage prefixes, search indexes, rate-limit counters, and websocket rooms.
7. Prevent IDOR across tenants: when loading by ID, always query with the tenant condition rather than load-then-compare; return 404 for foreign objects to avoid existence leaks.
8. Make exports, reports and aggregate queries tenant-scoped; review raw SQL and analytics queries explicitly.
9. Logging and audit: include tenant ID and actor ID in security events; never log personal data in clear. Controls: SC-08.
10. Include tenant isolation in each security review across every data path. Controls: SC-26.

Technology notes:

- PHP/Laravel: global scopes via a trait on tenant models; `stancl/tenancy` or `spatie/laravel-multitenancy`; ensure queued jobs use `TenantAware`; test `withoutGlobalScopes()` call sites.
- JS/TS/React/Node: Prisma middleware or client extensions that inject `tenantId`; Postgres RLS with a per-request transaction setting; AsyncLocalStorage for tenant context.
- WordPress/WooCommerce multisite: use `switch_to_blog` carefully and restore; capability checks per site.
- Python: `django-tenants` schemas; custom managers that require tenant; Celery tasks carry tenant ID.
- Shopify: key all data by shop domain verified through the session token or HMAC.
- AI agents/MCP: scope tools and memory stores by tenant so one tenant's context never reaches another's agent.

## Verification

1. Build a data-path inventory: tables, caches, queues, file prefixes and indexes with the scoping mechanism for each; attach it.
2. Write isolation tests with two tenants: tenant A's user requests tenant B's object by ID for read, update and delete; list endpoints must return only A's data; assert denial or 404.
3. Test that forging `tenant_id` in body, query, header or JWT claims is ignored or rejected.
4. Test background jobs and cache: run a job for tenant A and assert no tenant B data is touched; check cache key namespacing.
5. Grep for scope bypasses: `grep -rnE "(withoutGlobalScopes|withoutGlobalScope|\\$queryRaw|DB::raw|whereRaw|unscoped|\.objects\.all\(\))" <paths>` and justify each hit.
6. If using RLS: `psql -c "\d+ table"` and `SELECT * FROM pg_policies;` as evidence; confirm the application role does not own tables or have `BYPASSRLS`.
7. Run `semgrep --config auto --json --output semgrep-tenant.json .` and review missing-scope findings; scanners cannot prove isolation, so tests are the main evidence.

## Acceptance criteria

- [ ] Tenant is derived from authenticated server-side context only.
- [ ] Every tenant-owned table, cache, queue, file path and index is scoped, and missing scope fails closed.
- [ ] Cross-tenant read, write and delete tests fail as intended.
- [ ] Platform-admin and tenant-admin roles are separated and audited.
- [ ] Scope-bypass call sites are inventoried and justified.
- [ ] Security events record tenant and actor IDs without clear-text personal data.

## Evidence to record

- Data-path inventory with scoping mechanism.
- Isolation test results (test names and output).
- RLS policy listing or scope trait references.
- Scope-bypass inventory with justification.
- Controls addressed: SC-01, SC-03, SC-08, SC-09, SC-26.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets or another tenant's data in evidence; use synthetic tenants and redact.
- Never run cross-tenant probing against production or any environment that is not explicitly authorized; use seeded test tenants.
- Never trust a client-supplied tenant, organization or team identifier.
- Never rely on controller-level filtering alone.
- Never share caches, queues or file prefixes across tenants without namespacing.

## References

- OWASP ASVS V4 (Access Control), V8 (Data Protection); OWASP Multi-Tenant Application Security Cheat Sheet
- OWASP API Security Top 10 API1 Broken Object Level Authorization
- CWE-284, CWE-639, CWE-566, CWE-200
- NIST SP 800-53 AC-4 information flow (guidance only)

These references guide engineering practice; following them does not constitute compliance or certification.
