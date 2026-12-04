# Aether 0.1.15

## Fixed: provider switch deadlock after a usage limit

**Symptom.** A provider reached its usage limit. Sending with another provider was refused with
"wait for them to finish, or press Stop", but the composer showed no Stop button.

**Root cause.** The switch gate asks the old provider's live runtime whether it still has
background work. The ACP runtime (Antigravity) answers from in-memory flags, such as a
"background task completed" wake-up that never ran. The Stop button reads only persisted runs
and tasks, which were all finished. Nothing could clear the flags short of idle release or restart.

**Fix.** A refused send now asks **Stop previous provider and switch?** Confirming resends the same
message with `stopPreviousProvider`: this thread's old provider session is released, and its queued
wake-up runs are cancelled. Cancelling leaves everything running and keeps the draft.
Other threads' sessions are not touched. The refusal says when a usage limit was the cause.
After an app restart no old runtime exists, so the gate does not block.

**Not covered.** Held queued hand-offs still wait; sending a message and confirming releases them.
The refusal cannot list the individual in-memory tasks.

Also first shipped in an installer: the context meter with Refresh Context, and the
provider-independent Browse integration already on `main`.
