import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";

import { useComposerHandleContext } from "../../composerHandleContext";
import { InlineButton } from "../ui/button";

/** Cross-provider recovery next to the wait/resume controls of a stopped run. */
export function AetherRecoveryActions() {
  const gt = useGT();
  const navigate = useNavigate();
  const composer = useComposerHandleContext();
  return (
    <span className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1">
      {composer ? (
        <InlineButton touchTarget="padded" onClick={() => composer.current?.openModelPicker()}>
          {gt("Continue with another provider")}
        </InlineButton>
      ) : null}
      <InlineButton
        touchTarget="padded"
        onClick={() => void navigate({ to: "/aether", search: { section: "brain" } })}
      >
        {gt("Inspect handoff context")}
      </InlineButton>
      <InlineButton
        touchTarget="padded"
        onClick={() => void navigate({ to: "/aether", search: { section: "fallback" } })}
      >
        {gt("Fallback priorities")}
      </InlineButton>
    </span>
  );
}
