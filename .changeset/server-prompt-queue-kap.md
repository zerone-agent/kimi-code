---
'@moonshot-ai/kap-server': minor
---

Serve the unified per-agent prompt and compaction queue: submit prompts idempotently with PUT /sessions/{id}/prompts/{prompt_id} (replacing POST /sessions/{id}/prompts, which now returns 40001) with optional queue/steer delivery and accepted_as/turn_id receipts, mirror waiting commands over the WebSocket queue frame, reorder or abort queued commands, queue :compact while busy instead of returning 40910 (still rejecting duplicate compactions when one is already queued or running), publish agent idle status after a pre-start cancellation, and reject :reload with 40901 while commands remain queued. External scripts that submit prompts over REST must switch from POST to PUT.
