import { describe, expect, it } from "@effect/vitest";

import { ProviderInstanceId, type ModelSelection } from "@t3tools/contracts";

import { compileClaudeModelSelection } from "./claudeModelOptions.ts";
import {
  BUNDLED_CLAUDE_MODEL_CATALOG,
  normalizeClaudeCatalogEffort,
  scopeClaudeModelCatalog,
} from "./provider/ClaudeModelCatalog.ts";

const selection = (
  model: string,
  options: NonNullable<ModelSelection["options"]>,
): ModelSelection => ({
  instanceId: ProviderInstanceId.make("claude_test"),
  model,
  options,
});

describe("compileClaudeModelSelection", () => {
  it("compiles context, effort, and settings together", () => {
    expect(
      compileClaudeModelSelection(
        selection("claude-opus-4-6", [
          { id: "contextWindow", value: "1m" },
          { id: "effort", value: "max" },
          { id: "fastMode", value: true },
        ]),
      ),
    ).toMatchObject({
      apiModelId: "claude-opus-4-6[1m]",
      effort: "max",
      settings: { fastMode: true },
    });
  });

  it("runs Ultracode at the chosen effort and reads the old Ultracode effort as xhigh", () => {
    expect(
      compileClaudeModelSelection(
        selection("claude-opus-5-5", [
          { id: "effort", value: "high" },
          { id: "ultracode", value: true },
        ]),
      ),
    ).toMatchObject({ effort: "high", settings: { ultracode: true } });
    expect(
      compileClaudeModelSelection(
        selection("claude-opus-5-5", [{ id: "effort", value: "ultracode" }]),
      ),
    ).toMatchObject({ effort: "xhigh", settings: { ultracode: true } });
    const legacyTurnedOff = compileClaudeModelSelection(
      selection("claude-opus-5-5", [
        { id: "effort", value: "ultracode" },
        { id: "ultracode", value: false },
      ]),
    );
    expect(legacyTurnedOff.effort).toBe("xhigh");
    expect(legacyTurnedOff.settings.ultracode).toBe(false);
    expect(
      compileClaudeModelSelection(selection("claude-opus-5-5", [{ id: "effort", value: "high" }]))
        .settings,
    ).not.toHaveProperty("ultracode");
  });

  it("keeps old Ultracode defaults and selections at Extra High on custom models", () => {
    const customModel = (slug: string, choices: ReadonlyArray<string>) => ({
      slug,
      name: slug,
      capabilities: {
        optionDescriptors: [
          {
            id: "effort",
            label: "Reasoning",
            type: "select" as const,
            currentValue: "ultracode",
            options: choices.map((id) => ({ id, label: id, isDefault: id === "ultracode" })),
          },
        ],
      },
    });
    const catalog = scopeClaudeModelCatalog(BUNDLED_CLAUDE_MODEL_CATALOG, [
      customModel("claude-custom-tuned", ["high", "xhigh", "ultracode"]),
      customModel("claude-custom-no-xhigh", ["high", "ultracode"]),
    ]);

    for (const model of ["claude-custom-tuned", "claude-custom-no-xhigh"]) {
      expect(compileClaudeModelSelection(selection(model, []), catalog)).toMatchObject({
        effort: "xhigh",
        settings: { ultracode: true },
      });
      expect(
        compileClaudeModelSelection(
          selection(model, [{ id: "effort", value: "ultracode" }]),
          catalog,
        ),
      ).toMatchObject({ effort: "xhigh", settings: { ultracode: true } });
    }
  });

  it("sends no SDK effort alongside prompt-injected effort", () => {
    expect(
      compileClaudeModelSelection(
        selection("claude-sonnet-4-6", [{ id: "effort", value: "ultrathink" }]),
      ),
    ).toMatchObject({ effort: undefined, promptEffort: "ultrathink" });
  });

  it("sends no effort override for new, Auto or Default selections of every catalog model", () => {
    for (const { model } of BUNDLED_CLAUDE_MODEL_CATALOG.models) {
      for (const options of [
        [],
        [{ id: "effort", value: "auto" }],
        [{ id: "effort", value: "default" }],
      ]) {
        const compiled = compileClaudeModelSelection(selection(model.slug, options));
        expect(compiled.effort, `${model.slug} ${JSON.stringify(options)}`).toBeUndefined();
        expect(compiled.queryIdentity).toContain('"effort":null');
        // Fast mode is never switched on by an unset selection.
        expect(compiled.settings.fastMode).not.toBe(true);
      }
    }
  });

  it("sends every explicit level the model offers and returns to Auto when it is cleared", () => {
    for (const { model } of BUNDLED_CLAUDE_MODEL_CATALOG.models) {
      const effort = model.capabilities?.optionDescriptors?.find((d) => d.id === "effort");
      if (effort?.type !== "select") continue;
      const ids = effort.options.map((option) => option.id);
      expect(ids[0], model.slug).toBe("auto");
      expect(effort.options.filter((option) => option.isDefault).map((o) => o.id)).toEqual([
        "auto",
      ]);
      for (const id of ids.filter(
        (candidate) =>
          candidate !== "auto" && candidate !== "ultrathink" && candidate !== "ultracode",
      )) {
        expect(
          compileClaudeModelSelection(selection(model.slug, [{ id: "effort", value: id }])).effort,
          `${model.slug} ${id}`,
        ).toBe(normalizeClaudeCatalogEffort(BUNDLED_CLAUDE_MODEL_CATALOG, id, model.slug));
      }
      expect(
        compileClaudeModelSelection(selection(model.slug, [{ id: "effort", value: "auto" }]))
          .effort,
      ).toBeUndefined();
    }
  });

  it("falls back to Auto, not High, when a stored level is not offered by the new model", () => {
    expect(
      compileClaudeModelSelection(
        selection("claude-sonnet-4-6", [{ id: "effort", value: "bogus" }]),
      ).effort,
    ).toBeUndefined();
  });

  it("ignores thinking for catalog models without a thinking option", () => {
    expect(
      compileClaudeModelSelection(selection("claude-opus-5-5", [{ id: "thinking", value: false }]))
        .settings,
    ).not.toHaveProperty("alwaysThinkingEnabled");
  });

  it.each(["gateway-route", "gateway-route[1m]"])(
    "keeps explicit effort and thinking for %s outside the local catalog",
    (model) => {
      for (const thinking of [true, false]) {
        expect(
          compileClaudeModelSelection(
            selection(model, [
              { id: "effort", value: "max" },
              { id: "thinking", value: thinking },
            ]),
          ),
        ).toMatchObject({
          apiModelId: model,
          effort: "max",
          settings: { alwaysThinkingEnabled: thinking },
        });
      }
      const unconfigured = compileClaudeModelSelection(selection(model, []));
      expect(unconfigured.effort).toBeUndefined();
      expect(unconfigured.settings).toEqual({});
    },
  );
});
