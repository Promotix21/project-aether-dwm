# Aether development status

Tracks [PRODUCT_SPEC.md](PRODUCT_SPEC.md) §9 in order. Each item states what exists and how it was verified. "Verified" means a test or live run recorded in [TEST_REPORT.md](TEST_REPORT.md).

| #     | Area                                 | State             | Notes                                                                                                                                              |
| ----- | ------------------------------------ | ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Evidence and requirements            | Done              | Spec, security registry and evidence path (`/data/projects/aether-evidence/`) are in the repo.                                                     |
| 2     | Configurable provider recovery       | Not started       | Upstream waits for the reset and resumes the same provider. The live switch and recovery path (`t3 thread switch`) is verified.                    |
| 3     | Historical sessions                  | Upstream only     | Claude and Codex import exist upstream. Antigravity and OpenCode parsers, search and index are pending.                                            |
| 4–6   | Project Brain, onboarding, retrieval | Not started       |                                                                                                                                                    |
| 7     | Skill Library                        | Not started       |                                                                                                                                                    |
| 8     | Security control registry            | Done (data + doc) | `apps/server/src/security/controls.ts`, generated `SECURITY_CONTROLS.md`, 4 tests. Per-project control status is pending with the Security Center. |
| 9     | Security skills                      | Not started       |                                                                                                                                                    |
| 10–11 | Scanner adapters, findings, UI       | Not started       |                                                                                                                                                    |
| 12    | Knowledge graph                      | Not started       |                                                                                                                                                    |
| —     | Environment Health Center            | Partial           | Disk guard and guarded build scripts.                                                                                                              |

Blockers: Antigravity needs the one-time in-app sign-in before live Hydrogen turns.
