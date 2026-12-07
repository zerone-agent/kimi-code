---
'@moonshot-ai/core': minor
---

Add a unified command queue to the agent loop for prompts and host-delegated commands, with atomic reorder, cancel, and steer operations, truthful turn continuation while follow-up prompts are queued, and wakeup after prompt gate blocks or starting-turn cancellations. The loop inbox replaces the prompt-only pending list with mixed command entries.
