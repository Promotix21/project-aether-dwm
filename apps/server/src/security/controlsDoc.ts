// @effect-diagnostics nodeBuiltinImport:off globalConsole:off - Standalone doc generator.
import * as NodeFS from "node:fs";
import * as NodePath from "node:path";
import * as NodeURL from "node:url";

import { SECURITY_CONTROL_REGISTRY_VERSION, SECURITY_CONTROLS } from "./controls.ts";

const bullets = (items: ReadonlyArray<string>) => items.map((item) => `- ${item}`).join("\n");

export function renderSecurityControlsMarkdown(): string {
  const sections = SECURITY_CONTROLS.map((control) => {
    const technology = Object.entries(control.technology);
    return [
      `## ${control.id}: ${control.name}`,
      "",
      control.description,
      "",
      `**Applies when:** ${control.applicability.join(" ")}`,
      "",
      "**Verification**",
      "",
      bullets(control.verification),
      "",
      ...(technology.length > 0
        ? ["**Technology notes**", "", bullets(technology.map(([k, v]) => `\`${k}\`: ${v}`)), ""]
        : []),
      `**Skills:** ${control.skills.map((s) => `\`${s}\``).join(", ")} · **Tools:** ${control.tools.join(", ")}`,
      "",
      `**Evidence required:** ${control.evidence.join("; ")}.`,
      "",
      `**References:** ${control.references.join(", ")}`,
    ].join("\n");
  });
  return [
    "# Aether baseline security controls",
    "",
    `Registry version ${SECURITY_CONTROL_REGISTRY_VERSION}. Generated from \`apps/server/src/security/controls.ts\`. Do not edit by hand; run \`node apps/server/src/security/controlsDoc.ts --write\`.`,
    "",
    "These 27 controls are Aether's initial baseline, not a complete security standard, and Aether never claims compliance or certification. Each project tracks every control's status (`not-applicable`, `unverified`, `verified`, `failed`), related findings and last verified revision in its Security Center. A control that was not executed is `unverified`, never passed.",
    "",
    ...sections.flatMap((section) => [section, ""]),
  ].join("\n");
}

export const SECURITY_CONTROLS_DOC_PATH = NodePath.resolve(
  import.meta.dirname,
  "../../../../docs/SECURITY_CONTROLS.md",
);

if (process.argv[1] && NodeURL.pathToFileURL(process.argv[1]).href === import.meta.url) {
  const markdown = renderSecurityControlsMarkdown();
  if (process.argv.includes("--write")) {
    NodeFS.writeFileSync(SECURITY_CONTROLS_DOC_PATH, markdown);
    console.log(`Wrote ${SECURITY_CONTROLS_DOC_PATH}`);
  } else {
    process.stdout.write(markdown);
  }
}
