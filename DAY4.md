# Day 4 – Genie Agent and Web Application

## Objective

Integrate the existing commerce backend and authenticated MCP server with a conversational AI agent and web application, enabling natural-language food ordering with explicit user confirmation.

## 1. Genie Agent

Implemented Genie using Google's Gemini API and the existing MCP tools.

The agent supports:

- Multi-turn conversations and contextual recommendations.
- Restaurant discovery and menu exploration.
- Dietary, allergen, budget, delivery time and spice constraints.
- Cart management and quantity modifications.
- Clarifying questions for ambiguous requests.
- Order previews, confirmation, tracking and cancellation.

Explicit user constraints are maintained independently of model-generated arguments, while the commerce backend continues to enforce safety rules.

### Implementation

| File | Responsibility |
|---|---|
| `agent.ts` | Conversation orchestration, tool execution and confirmation handling |
| `model.ts` | Gemini integration, streaming, retries and quota management |
| `mcp-client.ts` | Authenticated MCP communication |
| `constraints.ts` | User constraint extraction and enforcement |
| `routes.ts` | Chat endpoints, sessions and streaming events |

## 2. Gemini and MCP Integration

Integrated Gemini through its native REST API with streaming responses and function calling.

The agent uses the authenticated MCP server for commerce operations, ensuring consistent business logic across the web application and external MCP clients.

Sensitive operations such as order placement and cancellation remain under application control rather than being directly accessible to the language model.

The streaming parser preserves function-call metadata and thought signatures without displaying internal thought text.

## 3. Web Application

Developed the frontend using Next.js, React and TypeScript.

Implemented:

- User registration, login and profile management.
- Conversational chat interface.
- Streaming assistant responses.
- Visible MCP tool execution.
- Live cart updates.
- Interactive order previews and confirmation controls.
- Order history, status updates and cancellation.

Gemini responses are received through SSE, while the Genie chat endpoint streams NDJSON events to the frontend.

## 4. Safety and Order Confirmation

Preserved the existing commerce safety guardrails and implemented application-controlled checkout.

- Orders require explicit user confirmation.
- Checkout confirmations are time-limited and single-use.
- Cart modifications invalidate previous previews.
- Orders exceeding the user's budget or ₹2,000 require additional approval.
- Dietary and allergen restrictions are enforced by the backend.
- Catalogue content is treated as untrusted data.

The language model cannot independently authorize purchases.

## 5. Gemini Reliability and Quota Optimization

During testing, Gemini returned HTTP 429 and HTTP 503 errors due to rate limits and model availability.

Implemented the following improvements:

- Configurable primary and fallback models.
- Request throttling and bounded retries.
- Daily quota detection and model cooldown handling.
- Model version logging.
- Configurable maximum agent iterations.
- Reduced conversation history.
- Deterministic handling of common cart and order commands.
- Draft cart preservation during model failures.

Operations such as viewing the cart, clearing the cart, previewing, confirming, tracking and cancelling orders can now be handled without Gemini requests.

## 6. Execution Metrics

Added conversation-level metrics for the upcoming evaluation framework.

| Metric | Description |
|---|---|
| `tool_calls` | Number of commerce tool calls |
| `model_calls` | Agent model invocations |
| `model_requests` | Outgoing Gemini request attempts |
| `input_tokens` | Reported input token usage |
| `output_tokens` | Reported output token usage |
| `latency_ms` | Total processing time |

## 7. Testing and Validation

Added seven Genie-specific automated tests covering authentication, constraint enforcement, streaming, checkout confirmation, multi-turn cart modifications and additional spending approval.

Successfully verified the following workflows through manual frontend testing:

| Test scenario | Result |
|---|---|
| Restaurant discovery | Passed |
| Natural-language ordering | Passed |
| MCP tool execution | Passed |
| Budget-constrained ordering | Passed |
| Live cart updates | Passed |
| Order preview and confirmation | Passed |
| Order placement and tracking | Passed |
| Quantity ambiguity handling | Passed |
| Cart clearing | Passed |
| Order cancellation | Passed |

A streaming parser regression caused by environment-variable initialization was identified and addressed. Final automated regression verification remains pending.

## 8. Security Review

Performed full and production dependency audits, initially identifying five high-severity findings.

Upgraded Zod from `3.25.76` to `4.6.7` and updated MCP schema type definitions for Zod 4 compatibility. Regression testing was completed following the migration.

The updated audit confirmed that the Zod vulnerability was resolved.

Four remaining findings originate from Prisma's configuration dependency chain, involving `deepmerge-ts` and `effect`.

Prisma and Prisma Client were retained at version `6.19.3` to avoid introducing breaking ORM changes before final evaluation. Further remediation requires controlled migration and compatibility testing.

Environment files were verified to be excluded from Git tracking.

Reviewed the MCP and Genie endpoints for authentication, request size limits, rate limiting and session management.

Added a global limit of five concurrent Genie conversation turns, per-user rate limiting for order endpoints and reliable session cleanup following MCP client failures.

Both backend and frontend production builds were successfully verified after the security changes.

## 9. Current Limitations

- Gemini API quotas restrict extensive testing.
- Request throttling increases response latency.
- Conversation sessions are stored in server memory.
- Order tracking currently uses polling rather than dedicated SSE.
- Dependency security remediation remains pending.
- Public deployment and full dataset evaluation are pending.

## Day 4 Outcome

Successfully integrated the commerce backend, authenticated MCP server, Gemini-powered conversational agent and web application.

The complete food ordering workflow, including restaurant discovery, cart management, explicit confirmation, order placement and cancellation, was manually tested.

The agent was also optimized to reduce unnecessary model requests and maintain essential commerce functionality during API quota limitations.