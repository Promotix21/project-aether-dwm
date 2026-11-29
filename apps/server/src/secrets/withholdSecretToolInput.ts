// A `request_secret` call with a pasted `value` carries the secret as a tool argument, so the
// value is withheld before any turn item or event is built. Idempotent: applying it at the
// adapters and again at the event store is harmless.

export const WITHHELD_SECRET_INPUT = "[secret withheld]";

const REQUEST_SECRET_NAME = /(?:^|[._:/-])request_secret$/;

const asRecord = (value: unknown): Readonly<Record<string, unknown>> | null =>
  typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Readonly<Record<string, unknown>>)
    : null;

const isRequestSecretName = (name: unknown): boolean =>
  typeof name === "string" && REQUEST_SECRET_NAME.test(name.trim());

const withholdValue = (
  input: Readonly<Record<string, unknown>>,
): Readonly<Record<string, unknown>> =>
  typeof input.value === "string" && input.value !== WITHHELD_SECRET_INPUT
    ? { ...input, value: WITHHELD_SECRET_INPUT }
    : input;

/** Handles a direct call and one routed through the deferred `tool_call` wrapper. */
export function withholdSecretToolInput(toolName: string | null | undefined, toolInput: unknown) {
  const input = asRecord(toolInput);
  if (input === null) return toolInput;
  if (isRequestSecretName(toolName)) return withholdValue(input);
  if (typeof toolName === "string" && /(?:^|[._:/-])tool_call$/.test(toolName.trim())) {
    const args = asRecord(input.arguments);
    if (args !== null && isRequestSecretName(input.name)) {
      const next = withholdValue(args);
      return next === args ? toolInput : { ...input, arguments: next };
    }
  }
  return toolInput;
}
