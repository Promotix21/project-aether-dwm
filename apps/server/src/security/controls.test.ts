// @effect-diagnostics nodeBuiltinImport:off -- Reads the generated doc to check it is in sync.
import * as NodeFS from "node:fs";

import { describe, expect, it } from "vite-plus/test";

import { findSecurityControl, SECURITY_CONTROLS } from "./controls.ts";
import { renderSecurityControlsMarkdown, SECURITY_CONTROLS_DOC_PATH } from "./controlsDoc.ts";

const SECURITY_SKILLS = new Set([
  "secure-coding",
  "authentication-security",
  "authorization-security",
  "api-security",
  "database-security",
  "secrets-management",
  "payment-security",
  "dependency-security",
  "frontend-security",
  "infrastructure-security",
  "multi-tenant-security",
  "mobile-security",
  "desktop-security",
  "ai-agent-security",
  "security-audit",
  "release-readiness",
  "incident-response",
]);

describe("security control registry", () => {
  it("holds exactly the 27 baseline controls in order", () => {
    expect(SECURITY_CONTROLS.map((control) => control.id)).toEqual(
      Array.from({ length: 27 }, (_, index) => `SC-${String(index + 1).padStart(2, "0")}`),
    );
    expect(findSecurityControl("SC-19")?.name).toBe("Server-Side Payment and Pricing Integrity");
    expect(findSecurityControl("SC-28")).toBeUndefined();
  });

  it("gives every control the fields a reviewer needs", () => {
    for (const control of SECURITY_CONTROLS) {
      expect(control.name.length, control.id).toBeGreaterThan(0);
      expect(control.description.length, control.id).toBeGreaterThan(20);
      expect(control.applicability.length, control.id).toBeGreaterThan(0);
      expect(control.verification.length, control.id).toBeGreaterThan(0);
      expect(control.evidence.length, control.id).toBeGreaterThan(0);
      expect(control.tools.length, control.id).toBeGreaterThan(0);
      expect(control.references.length, control.id).toBeGreaterThan(0);
      expect(control.skills.length, control.id).toBeGreaterThan(0);
    }
  });

  it("links only to skills in the security engineering pack", () => {
    const linked = new Set(SECURITY_CONTROLS.flatMap((control) => control.skills));
    for (const skill of linked) expect(SECURITY_SKILLS.has(skill), skill).toBe(true);
  });

  it("keeps docs/SECURITY_CONTROLS.md in sync with the registry", () => {
    expect(NodeFS.readFileSync(SECURITY_CONTROLS_DOC_PATH, "utf8")).toBe(
      renderSecurityControlsMarkdown(),
    );
  });
});
