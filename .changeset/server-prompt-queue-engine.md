---
'@moonshot-ai/agent-core-v2': minor
---

Route prompts and manual compactions through the core loop's unified command queue so busy sessions queue work in order without transient idle states, premature subagent completion, or duplicate prompt-submit hooks. Queued compactions resume when the active turn is cancelled, while duplicate manual compactions are rejected if one is already queued or running.
