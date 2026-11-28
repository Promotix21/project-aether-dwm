---
name: database-security
description: Secure database access with parameterized queries, least-privilege accounts, sensitive-column protection and data isolation. Use when writing queries, migrations, ORM models, or database configuration.
license: MIT
metadata:
  category: security
  version: "1.0.0"
  controls: "SC-03, SC-10"
  activation-keywords: "sql, query, database, migration, orm, schema, postgres, mysql, sqlite, raw query, prepared statement, db user, grant"
  activation-paths: "**/migrations/**, **/models/**, **/repositories/**, **/db/**, **/*.sql, **/database/**, **/prisma/**"
  activation-dependencies: "prisma, typeorm, sequelize, knex, drizzle-orm, pg, mysql2, better-sqlite3, doctrine/dbal, illuminate/database, sqlalchemy, psycopg2, django, room"
  permissions: "read"
---

# Database Security

The database holds the most valuable data and is a classic injection and over-privilege target. This skill ensures queries are parameterized, the application connects with a least-privilege account, sensitive columns are protected, the database is not publicly reachable, and data isolation is enforced below the controller layer.

## When this skill activates

Activate when a task writes or changes SQL, ORM queries, migrations, schema, seeders, connection configuration, database users or grants, backups, or stored sensitive data (credentials, tokens, personal or payment-adjacent data).

## Instructions

1. Find every query site. Use parameterized statements or the ORM builder everywhere; never concatenate or template untrusted values into SQL. Dynamic identifiers (column or table names, `ORDER BY`) must come from an allowlist. Controls: SC-10.
2. Audit raw-query escape hatches: Laravel `DB::raw`, `whereRaw`, `orderByRaw`; Prisma `$queryRawUnsafe`; Sequelize `query` with interpolation; Knex `raw`; WordPress `$wpdb->query` without `prepare`; Python f-string SQL.
3. Create a dedicated application database user with only the privileges it needs (typically SELECT, INSERT, UPDATE, DELETE on its schema). Keep DDL rights on a separate migration account; never run the app as root or superuser. Controls: SC-03.
4. Do not expose the database port publicly; bind to localhost or a private network and require TLS for remote connections. Docker: do not publish `5432`/`3306` to the host interface unless required and firewalled.
5. Protect sensitive data: hash passwords (see authentication-security), encrypt high-sensitivity columns with application-level or database encryption using managed keys, and avoid storing data you do not need (never store card numbers or CVV).
6. Enforce isolation in the data layer: scope every query by owner or tenant via global scopes, row-level security (PostgreSQL RLS), or repository methods that require the scope argument (see multi-tenant-security).
7. Make migrations safe: review for destructive operations, back up before running on shared data, and never put secrets or real personal data in migrations or seeders.
8. Handle backups and dumps as sensitive: encrypt, restrict access, keep them out of web roots and repositories.
9. Limit result size and use pagination to prevent bulk extraction; log query errors without bound parameters containing secrets.

Technology notes:

- PHP/Laravel: Eloquent bindings by default; `$hidden` on models for sensitive attributes; encrypted casts for sensitive fields.
- JS/TS/React/Node: tagged-template drivers (`postgres`, `sql` tags) or ORMs; validate IDs with a schema first.
- WordPress/WooCommerce: dedicated DB user, non-default table prefix, `$wpdb->prepare` for every dynamic query.
- Python: DB-API placeholders (`cursor.execute(sql, params)`), SQLAlchemy bound parameters.
- Android/Kotlin: Room `@Query` with bind arguments; SQLCipher where local data is sensitive.
- Docker/VPS: private network for the DB container, secrets via runtime secrets not image layers.

## Verification

1. Inventory raw queries: `grep -rnE "(DB::raw|whereRaw|orderByRaw|queryRawUnsafe|\\$wpdb->(query|get_)|execute\(f\"|execute\(.*\+)" <paths>`; record each with a disposition.
2. Run `semgrep --config auto --json --output semgrep-db.json .`; review SQL injection findings. For Python also run `bandit -r . -f json -o bandit.json`.
3. Add injection tests: pass `' OR '1'='1`, `1; DROP TABLE x`, and quote/unicode payloads to every search, filter and sort parameter; assert unchanged results and no error leakage.
4. List grants for the application user (for example `SHOW GRANTS FOR 'app'@'%';` or `\du+` and `\dp` in psql) on an authorized database and attach the output with hostnames redacted.
5. Write cross-user and cross-tenant read tests that must fail.
6. Confirm the database is not reachable publicly: `docker compose config | grep -n ports`, firewall rules, or an authorized `nmap -p 3306,5432 <host>` against your own host only.
7. Run `trivy config .` to flag exposed ports and insecure compose or Terraform settings.

## Acceptance criteria

- [ ] No query contains concatenated untrusted input; dynamic identifiers use allowlists.
- [ ] Application account is least privilege and separate from the migration account.
- [ ] Database port is not publicly reachable and remote connections use TLS.
- [ ] Sensitive columns are hashed or encrypted; unnecessary sensitive data is not stored.
- [ ] Cross-user and cross-tenant read tests fail as intended.
- [ ] Backups and dumps are access controlled and outside web roots and git.

## Evidence to record

- Raw-query inventory with dispositions.
- Grant listing for the application user (redacted).
- Injection and isolation test results.
- Network exposure evidence and Trivy or Semgrep output with revision.
- Controls addressed: SC-03, SC-10.

## Never

- Never claim a check passed if it did not run.
- Never print or store raw secrets; redact connection strings, passwords and dump contents.
- Never run injection tests, scans or privilege probes against databases or hosts that are not explicitly authorized; use local or disposable data.
- Never connect the application as root, `sa` or a superuser.
- Never build SQL by string formatting, even for "trusted" values that originate from user input earlier.
- Never commit dumps, seeds with real personal data, or `.env` database credentials.

## References

- OWASP ASVS V5.3, V8 (Data Protection)
- OWASP Top 10 A03 Injection; OWASP SQL Injection Prevention Cheat Sheet; Database Security Cheat Sheet
- CWE-89, CWE-284, CWE-311, CWE-250
- NIST SP 800-53 AC-6 least privilege (guidance only)

These references guide engineering practice; following them does not constitute compliance or certification.
