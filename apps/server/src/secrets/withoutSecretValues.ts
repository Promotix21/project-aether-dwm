import type { OrchestrationV2DomainEvent } from "@t3tools/contracts";

import { redactSecretLiteralsDeep } from "./secretLiterals.ts";
import { withholdSecretToolInput } from "./withholdSecretToolInput.ts";

const withholdPastedInput = (event: OrchestrationV2DomainEvent): OrchestrationV2DomainEvent => {
  if (event.type !== "turn-item.updated" || event.payload.type !== "dynamic_tool") return event;
  const { payload } = event;
  const input = withholdSecretToolInput(payload.toolName, payload.input);
  return input === payload.input ? event : { ...event, payload: { ...payload, input } };
};

/** The last stop before events are stored: the one place every agent event passes through. */
export function withoutSecretValues<
  A extends { readonly events: ReadonlyArray<OrchestrationV2DomainEvent> },
>(input: A): A {
  let changed: Array<OrchestrationV2DomainEvent> | undefined;
  input.events.forEach((event, index) => {
    const next = redactSecretLiteralsDeep(withholdPastedInput(event));
    if (next !== event) {
      changed ??= input.events.slice();
      changed[index] = next;
    }
  });
  return changed === undefined ? input : { ...input, events: changed };
}
