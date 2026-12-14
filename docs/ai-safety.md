# AI safety design requirements

No external LLM is enabled in this package. Before enabling AI:
- Retrieve only data the authenticated user is authorized to access.
- Treat shipment notes, documents and tool outputs as untrusted.
- Allowlist tools and validate every tool input.
- Require human approval for dispatch changes, cancellation and other consequential actions.
- Audit model/version, prompt version, source IDs, tool calls and approval outcome.
- Enforce rate/cost limits and deterministic fallback behaviour.
