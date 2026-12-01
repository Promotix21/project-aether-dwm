# Aether product specification

The version-controlled source of Aether's requirements. Future agents implement from this file instead of asking the owner to restate them. When a directive changes a requirement, edit the affected section. Do not append a second account. Status lives in [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md), evidence in [TEST_REPORT.md](TEST_REPORT.md), the security baseline in [SECURITY_CONTROLS.md](SECURITY_CONTROLS.md), and provider facts in [PROVIDER_CAPABILITIES.md](PROVIDER_CAPABILITIES.md).

## 1. Vision

Aether is a native multi-agent development workspace forked from T3 Code (`aether/upstream-baseline` = `38aaacd4`). One logical development session survives provider switches, usage limits, restarts and months of absence. The project's requirements, decisions, skills, security posture and evidence stay with the project, not with any single AI provider. Development must be able to continue on free models after every subscription is exhausted.

## 2. Providers

| Priority | Provider                       | Requirement                                                                                                                                                                                                                                                                                                                                   |
| -------- | ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Primary  | OpenAI Codex                   | Native app-server integration, native login reuse.                                                                                                                                                                                                                                                                                            |
| Primary  | Anthropic Claude Code          | Agent SDK integration. Configurable plugin inheritance: inherit global plugins (default), project plugins only, isolated Aether plugin config, or selected approved plugins. Show inherited integrations and their auth needs. Never modify the user's plugins, and never claim isolation the provider cannot enforce.                        |
| Primary  | Google Antigravity CLI (`agy`) | Isolated per-instance sign-in, completed once in Aether's provider settings. Discover models and reasoning levels dynamically, including the `gemini-4-hydrogen-{low,medium,high,xhigh}` variants. Never hardcode the catalog. Antigravity is **not** the standalone Gemini CLI.                                                              |
| Primary  | OpenCode                       | First-class. Dynamic provider and model discovery. Billing class per model: free, subscription, usage-based paid, local or unknown. Never silently select Google Vertex or any paid backend. Unknown billing is never auto-selected as a free fallback. Supports resume, history import, streaming, tools, usage-limit handling and fallback. |
| Hidden   | Standalone Gemini CLI          | Not a required provider. Hidden or disabled by default. Keep generic ACP compatibility only. Do not troubleshoot its auth, Cloud Code API or billing, and do not change Google Cloud configuration.                                                                                                                                           |

Other upstream providers (Cursor, Grok, Kiro, Pi, Muse, fx, ACP registry) stay available but are not priorities.

## 3. Provider recovery and fallback

- Recovery modes, configurable globally and per project: **wait** for the current provider, **ask** the user to pick another provider (default), or **auto-continue** through the configured fallback chain (opt-in).
- An ordered fallback chain, customizable globally and per project, for example Codex → Claude Code → Antigravity → OpenCode free. This order is an example, not a hardcoded default.
- A **Free Models Only** fallback option. With it on, automatic fallback never selects a usage-based paid model or one whose billing is unknown.
- On a usage-limit or availability failure: classify it from provider evidence, keep the logical thread, checkpoint, keep the latest requirements and git state, mark incomplete operations, stop or isolate the interrupted run, find eligible providers (billing rules apply), build a portable handoff without needing the failed provider, continue, and record the recovery event.
- Prevent duplicate execution, overlapping edits by an interrupted agent, and fallback loops.
- UI: continue with another provider, wait and resume, inspect handoff, cancel task, configure fallback priorities.
- Tests use simulated structured rate-limit events plus real provider execution. Always label simulations as such. Never exhaust quotas on purpose.

## 4. Historical session intelligence

Read-only discovery and import for Claude Code, Codex, Antigravity (where supported) and OpenCode, building on upstream `AgentSessionScanner`/`AgentSessionImporter`. Evaluate SessionFlow (https://github.com/HarryHeYu/sessionFlow) for existence, license and approach before reuse. Requirements: version-aware parsers, project association by canonical repository identity, duplicate detection, incremental indexing, full-text search, provider/date/project filters, conversation inspection, file references, portable handoffs from historical sessions, and native resume where supported. Use explicit scope only. Never auto-import unrelated personal conversations, never import credentials, and never modify source session files.

## 5. Project Brain

A provider-independent, per-project knowledge store on Aether's existing persistence. Categories: requirements, architecture, technology stack, files and components, API endpoints, database entities, integrations, decisions, user preferences, user corrections, approved and rejected approaches, known issues, completed and pending tasks, deployment history, security requirements, historical sessions and test evidence.

Each record carries: project identity, category, content, source, evidence reference, created and updated time, verification status, current or superseded status, related records, and originator (user or agent). Unverified AI statements are never authoritative. Records support editing, correction, pinning, deletion and decision supersession.

**Onboarding:** when a project is opened, offer to initialize or refresh its Brain. Deterministic indexing comes first. It reads repository structure, README and docs, AGENTS.md, CLAUDE.md and GEMINI.md, manifests, build scripts, entry points, framework config, git history, migrations, API definitions, tests and relevant historical sessions. It produces an evidence-backed profile and updates incrementally. It never executes repository scripts while indexing and never spends paid credits. Optional AI-assisted analysis may use an authorized connected provider.

**Retrieval:** SQLite FTS or an equivalent, ranked by task, file and time relevance, user pins and decision precedence. It applies context budgets and secret redaction, provides context progressively, and never injects whole histories. It feeds new provider sessions, handoffs, historical recovery, worker delegation, security reviews and development tasks. It shows which memories were provided, and it is exposed through controlled MCP tools.

**Knowledge graph:** evidence-backed deterministic relationships among features, requirements, files, functions, components, APIs, dependencies, decisions, tasks, sessions, security findings and documentation. The graph interface must be ready for interactive visualization. No fictional relationships.

## 6. Universal Skill Library

Agent Skills-compatible `SKILL.md` packages (https://agentskills.io/specification): built-in, global, project and imported skills, with categories, versions, trust status, permission requirements and provider compatibility. Supports progressive loading, manual and automatic activation, search and editing, and preserves active skills across handoffs. Skill instructions reach providers that lack native skill support. Imported skills can never widen user permissions or cross application security boundaries.

**Security Engineering pack (first, fully implemented):** secure-coding, authentication-security, authorization-security, api-security, database-security, secrets-management, payment-security, dependency-security, frontend-security, infrastructure-security, multi-tenant-security, mobile-security, desktop-security, ai-agent-security, security-audit, release-readiness, incident-response. Each includes activation criteria, actionable instructions, verification methods and acceptance criteria. Automatic activation examples: auth changes activate authentication-security; multi-tenant data access activates authorization-security and multi-tenant-security; Stripe activates payment-security; MCP work activates ai-agent-security; deployment preparation activates release-readiness.

**Later packs, each built with real content (never empty placeholders):** UI/UX Design, SEO and AEO, Performance, Quality Assurance, Accessibility, Database Engineering, DevOps, Documentation, Code Review, E-commerce, AI and Agent Engineering.

## 7. Security Center

- The 27-control baseline in [SECURITY_CONTROLS.md](SECURITY_CONTROLS.md), also held as structured application data.
- Findings registry fields: project, finding ID, control ID, title, description, severity, confidence, component, file and line, discovery source, redacted evidence, remediation, assigned agent, status, git revision, verification results, and related task or session. Statuses cover open, remediated, independently verified, false positive, accepted risk and blocked check. Findings are isolated per project, deduplicated, and never store raw credentials.
- Scanner adapters share one interface: availability, version, project compatibility, configuration, execution, cancellation, timeouts, structured results, severity normalization, evidence extraction, redaction and errors. Candidates: Gitleaks, Semgrep, OSV-Scanner, Trivy, OWASP ZAP, Bandit, Checkov, Hadolint, npm audit, Composer audit. Start with lightweight ones and verify license and resources first. Active testing only against explicitly authorized environments.
- UI shows applicable, verified and unverified controls, findings with severity and evidence, scan history, remediation, independent review and release readiness. No fabricated scores or simulated findings shown as real.
- Technology profiles: PHP/Laravel, JS/TS, React/Node, WordPress/WooCommerce, Shopify, multi-tenant SaaS, Android/Kotlin, Python, Electron, Docker/VPS, AI agents/MCP. Cite OWASP, CWE and NIST guidance. Never claim compliance or certification.
- Release governance: each assessment records the audited revision and its applicable, passed, failed and unverified checks, critical findings, accepted risks and regression results. Verified unresolved critical findings block release-ready. An assessment goes stale after relevant changes. Remediation needs evidence.

## 8. Remaining master-directive scope

**Status at V1 (`aether/v1.0.0`):** delivered from this list: knowledge graph visualization, file workspace, integrated terminal, browser preview, git worktrees and delegation, MCP integrations, Security Center release readiness, and several accounts per provider. **Post-V1 backlog under feature freeze:** Kanban and roadmap, the Environment Health Center beyond the disk guard, extra skill packs, the Granular-inspired redesign, orchestration enhancements (boss-worker UI, delegation depth caps), preview annotations, quality gates and wider release governance. Backlog items start only from daily-use feedback.

Boss-worker orchestration; Kanban and roadmap; knowledge graph visualization; file workspace; integrated terminal; browser preview with visual annotations; git worktrees; credential vault; MCP integrations; a professional Granular-inspired workspace redesign; engineering quality gates; release governance; and an **Environment Health Center** covering disk, CPU/RAM, cache sizes, runtime and package-manager versions, provider connectivity and auth, dev servers, port conflicts, orphaned processes, temp test artifacts and dependency health. It warns before resource-exhausting operations and never auto-deletes user data.

## 9. Implementation order (milestone 03 onward)

1. Preserve evidence and requirements. 2. Configurable provider recovery. 3. Historical session discovery. 4. Project Brain persistence. 5. Onboarding. 6. Retrieval in provider sessions. 7. Skill Library. 8. Security registry. 9. Security skills. 10. Scanner adapters and findings. 11. Brain and Security Center UI. 12. Graph foundation. 13. The rest of §8. When something is blocked, continue with independent work. Items 1–12 are complete at V1; item 13 is the post-V1 backlog in §8.

## 10. Milestone 03 acceptance criteria

A simulated usage-limit event offering an alternative provider · authorized cross-provider continuation · historical discovery for supported providers · a real profile generated for an existing project · Brain memory surviving restart · retrieval of relevant historical context · correct handling of superseded decisions · security skill activation during a matching task · skill preservation across a handoff · all 27 controls persisted and inspectable · a synthetic issue detected by a supported scanner · evidence-backed finding persistence · redaction and project isolation. Report each item as a real integration test, simulation, manual verification or unexecuted check.

## 11. Development rules

- Do not restart, repeat completed research or rebuild working infrastructure. Reuse upstream. Keep the app runnable and git history intact.
- Make coherent local commits with the repository's configured identity (repo-local config only) and AI co-author trailers. Push only validated work to `origin`; never publish to `upstream` or another project.
- Keep credentials, provider authentication data, runtime databases, evidence and private conversations out of the repository.
- No paid services, API keys or quota exhaustion without approval. Use existing subscriptions.
- Respect the disk guards (`aether:*` scripts) and keep large temporary and evidence data outside the source tree. Durable evidence is kept locally, never committed.
- Never treat a build or commit as authorization to deploy.
