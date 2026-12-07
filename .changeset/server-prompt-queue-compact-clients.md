---
'@moonshot-ai/klient': minor
'@moonshot-ai/kimi-code-sdk': patch
'@moonshot-ai/acp-server': patch
---

Queue manual compaction behind active turns and queued prompts through the session command queue instead of rejecting when the agent is busy; klient compaction now returns the command id and whether it started immediately or was queued.
