---
"@moonshot-ai/kimi-code-oauth": minor
---

Add inference-key authentication and synchronization of Zerone Router's `auto` and Kimi models with a default context length of 512,000 tokens, preserving saved settings for supported models during refresh. Remove unsupported aliases, including non-Kimi models and models with the `kimi-3-` upstream provider prefix, and clear a default selection that points to a removed alias. Use a different custom provider ID to retain an unrestricted model list.
