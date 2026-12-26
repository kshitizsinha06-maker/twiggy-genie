# Twiggy Genie — Architecture

Twiggy Genie is a simulated food-ordering system with two entry points: the Genie web assistant and external clients that support authenticated Model Context Protocol (MCP). Both use the same commerce rules and PostgreSQL data. The language model interprets requests and prepares a draft; it does not own prices, dietary validation, order state or checkout authorization.

## 1. System overview

```mermaid
flowchart LR
    U[User] --> W[Next.js web app]
    X[External MCP host] -->|Bearer token| M
    subgraph B[Express backend]
        A[Authentication and REST routes]
        G[Genie conversation host]
        M[MCP server /mcp]
        C[Commerce services]
        T[Order simulator]
        A --> G
        A --> C
        G -->|MCP SDK over loopback HTTP| M
        M --> C
        G -->|Host-controlled extra approval| C
    end
    W -->|HTTPS in deployment / NDJSON chat| A
    G <-->|Gemini streaming REST| L[Gemini]
    C --> P[(PostgreSQL via Prisma)]
    A --> P
    T --> P
```

| Component | Responsibility |
|---|---|
| Next.js frontend | Signup, login, profile, streaming chat, tool trace, cart preview, confirmation and order tracking |
| Express REST API | Authentication, profile management and commerce endpoints |
| MCP server | Typed tools with per-user authorization over Streamable HTTP |
| Genie host | Conversation state, model/tool orchestration, confirmation gates and streaming events |
| Commerce services | Catalogue filtering, cart validation, exact checkout and order lifecycle |
| PostgreSQL | Persistent users, profiles, catalogue, carts, confirmations and orders |
| Gemini | Natural-language reasoning and tool selection |
| Evaluation runner | Independent outcome verification and reproducible metrics |

A TypeScript npm workspace keeps the backend and frontend separate while sharing a single repository. Express is the long-running process for MCP, streaming chat and the order simulator. Prisma manages PostgreSQL queries and migrations; Zod validates inputs and public tool outputs.

## 2. Source layout

| Path | Purpose |
|---|---|
| `apps/server/prisma/schema.prisma` | Data model and relationships |
| `apps/server/prisma/seed.ts` | Catalogue validation and seeding |
| `apps/server/src/app.ts`, `auth.ts`, `profile.ts` | HTTP entry points and authenticated identity |
| `apps/server/src/commerce/` | Shared domain logic, transactions and simulator |
| `apps/server/src/mcp/` | MCP transport, tool registration and output schemas |
| `apps/server/src/genie/` | Agent, model adapter, MCP client, constraint handling and chat routes |
| `apps/web/app/` | React interface and streaming client |
| `scripts/evaluate.mjs`, `scripts/evaluation/` | Evaluation runner, scoring and tests |

## 3. Data model

The seed preserves the supplied identifiers for 120 restaurants and 3,000 dishes in six cities. Operational entities use generated UUIDs.

```mermaid
erDiagram
    USER ||--o| PROFILE : has
    USER ||--o| CART : owns
    USER ||--o{ CONFIRMATION : requests
    USER ||--o{ ORDER : places
    RESTAURANT ||--o{ DISH : serves
    RESTAURANT o|--o{ CART : supplies
    RESTAURANT ||--o{ ORDER : receives
    CART ||--o{ CART_ITEM : contains
    DISH ||--o{ CART_ITEM : references
    CART ||--o{ CONFIRMATION : previews
    CONFIRMATION ||--o| ORDER : authorizes
    ORDER ||--o{ ORDER_ITEM : snapshots
```

| Entity | Important fields and rules |
|---|---|
| User | Unique email for normal users, password hash, evaluation-account flag |
| Profile | Address, city, coordinates, diet, allergens, budget; keyed by user ID |
| Restaurant | Cuisine, city, location, rating, opening information, description and availability flag |
| Dish | Restaurant ID, price, preparation time, diet, Jain flag, spice level and listed allergens |
| Cart | Unique user ID, optional restaurant, version, persisted request constraints |
| CartItem | Unique cart/dish pair and quantity |
| Confirmation | User and cart IDs, cart version, snapshot digest, total, expiry and approval/consumption timestamps |
| Order | User, restaurant, unique confirmation ID, address, total, ETA and status |
| OrderItem | Purchase-time dish identifier, name, unit price, quantity, diet and allergen snapshot |

Signup and evaluation-token creation initialize a profile and cart. A cart is restricted to one restaurant at a time. Order items retain purchase-time data rather than depending on mutable menu values. Catalogue and order indexes support city/availability filtering and user/status lookups.

## 4. Authentication and trust boundaries

Passwords are hashed with Node.js scrypt using random salts. Login issues an HS256 JWT with issuer, audience, subject and expiry claims. Standard tokens expire after one hour; evaluation tokens expire after 24 hours.

The authentication middleware validates the token and checks that its user exists. The server derives identity from verified claims, never from a user ID proposed by the model or supplied to a commerce tool. Ownership-scoped queries prevent clients from accessing another user's cart, preview or order.

`POST /api/eval/token` creates a fresh synthetic evaluation identity using the supplied diet, allergens, city and budget. It is intentionally accessible without login when enabled. The endpoint is rate-limited and must be restricted to a dedicated synthetic evaluation environment.

The browser stores its token in session storage. This supports the prototype's bearer authentication flow but is not an HttpOnly-cookie session or OAuth implementation. Browser XSS, token theft and external host authorization remain production security concerns.

## 5. MCP transport

`POST /mcp` uses the official MCP TypeScript SDK in stateless Streamable HTTP mode. Each authenticated request creates a server and transport scoped to that identity. Browser origins are checked, requests are rate-limited and request bodies are bounded. Clients without an Origin header still require a valid bearer token.

The same domain functions back REST and MCP. There is no separate copy of commerce validation in the agent.

| Category | Tools |
|---|---|
| Catalogue | `search_restaurants`, `get_menu` |
| Draft | `add_to_cart`, `view_cart`, `update_cart_item`, `replace_cart_item`, `remove_from_cart`, `clear_cart` |
| Checkout | `preview_order`, `place_order` |
| Orders | `track_order`, `cancel_order` |

Successful results have validated structured output; domain errors use stable codes and readable error content. The required eight tools and four draft editors were exercised through the official SDK client, and MCP Inspector was used for manual interoperability testing. Compatibility with every external assistant has not been established.

Genie connects to its own MCP endpoint over loopback HTTP using the user's bearer token. Extra spending approval is a host-controlled commerce operation, not an LLM-callable MCP tool.

## 6. Genie conversation flow

```mermaid
flowchart TD
    A[Authenticated chat request] --> B[Load user context and conversation]
    B --> C{Recognized deterministic request?}
    C -->|Yes| D[Host handles clarification, cart, approval or tracking]
    C -->|No| E[Extract explicit constraints and load cart]
    E --> F[Gemini chooses allowed tools]
    F --> G[Host filters calls and merges constraints]
    G --> H[MCP executes commerce rules]
    H --> I{Draft preview available?}
    I -->|No, more reasoning needed| F
    I -->|Yes| J[Emit exact preview and approval ID]
    F -->|Text response or limit reached| K[Finish turn]
    J --> K
    D --> K
```

`POST /api/genie/chat` receives a conversation UUID, user message and optional approval ID. The server maintains bounded conversation state keyed by authenticated user and conversation ID. This includes recent messages, request constraints, a pending preview and the latest order identifier. Recent delivered orders provide optional preference context; there is no trained preference model or durable chat-history store.

The model receives a restricted set of tool declarations. The host validates which tools may execute and preserves explicit user constraints. Checkout, extra approval and cancellation are outside the model's control. Recognized recommendation-only requests cannot mutate the cart or generate a checkout preview.

For common operations such as an unambiguous single-item quantity change, explicit cart preview or user confirmation, the host can execute MCP operations without model inference. A fresh vague meal request produces a clarification question. More complex requests use bounded model/tool rounds.

Gemini responses stream to the backend using SSE. The backend sends newline-delimited JSON (NDJSON) events to the browser, including `text`, `tool_start`, `tool_end`, `cart`, `preview`, `preview_clear`, `order`, `metrics`, `error` and `done`. The frontend updates the chat and cart as events arrive. It does not execute model tool calls itself.

## 7. Commerce rules

The server checks catalogue data using the saved profile and applicable explicit constraints:

- **Diet:** Jain allows only vegetarian dishes marked Jain-friendly; vegetarian excludes egg and non-vegetarian items; eggetarian permits vegetarian and egg dishes; nonveg permits all types subject to other restrictions.
- **Allergens:** The exclusion set combines profile allergens and recognized request exclusions. Egg-type items imply egg even if that tag is missing.
- **Budget:** The explicit cart-total limit is hard. The profile's default budget is soft and exceeding it requires further approval.
- **Availability and location:** Only eligible open restaurants in the user's delivery city may supply orders. The dataset's availability flag is authoritative for this simulation.
- **Spice:** Requested spice bounds are checked against catalogue values; conflicting bounds are rejected.
- **ETA:** Haversine distance estimates travel time at 20 km/h. For a cart containing one restaurant, ETA is the longest preparation time plus travel time, assuming parallel preparation.

Prices are integer INR values. Cart total is the sum of unit price multiplied by quantity; the simulated delivery fee is zero. Explicit restrictions persist with the cart and are reapplied at preview and placement.

For example, a ₹272 dish in a cart with a hard ₹300 limit cannot be increased to two servings. The transaction fails, leaving the original one-serving draft intact.

These checks depend on the accuracy of the supplied catalogue. They cannot guarantee kitchen cross-contact safety or actual delivery times.

## 8. Checkout and concurrency

```mermaid
sequenceDiagram
    participant U as User
    participant G as Genie host
    participant C as Commerce services
    participant D as PostgreSQL
    G->>C: preview_order via MCP
    C->>D: Lock user and validate snapshot
    D-->>C: Persist confirmation with expiry
    C-->>G: Exact preview and confirmation ID
    G-->>U: Show items, total, ETA and approval ID
    U->>G: Explicit yes with current approval ID
    G->>C: place_order via MCP
    alt Total above INR 2000 or default budget
        C-->>G: Additional approval required
        G-->>U: Request separate confirmation
        U->>G: Second explicit yes with new approval ID
        G->>C: Record additional approval
        G->>C: place_order via MCP
    end
    C->>D: Revalidate, consume ID, create order, clear cart atomically
    D-->>C: Persisted order
    C-->>G: Order details
    G-->>U: Order placed
```

A preview expires after five minutes. It stores the cart version, total and deterministic SHA-256 digest of the validated cart and profile snapshot. On placement, the server verifies ownership, expiry, unused status, cart version and digest against current data. It rejects stale, foreign or reused confirmations.

Genie's pending approval ID is distinct from the commerce confirmation ID. A later user message must match the current pending approval. A high-value checkout requires a separate second user confirmation; the first attempt records approval state without creating an order. Explicit spending limits cannot be overridden by additional approval.

A per-user PostgreSQL row lock acquired with `SELECT ... FOR UPDATE` serializes related profile, cart and checkout mutations inside a Prisma transaction. Confirmation consumption, order creation, item snapshots and cart cleanup are atomic. The unique order confirmation relationship provides another barrier against duplicate placement. Failed cart mutations roll back.

The Genie router also limits concurrent chat turns. Its in-memory busy-user protection is process-local; database locks are the cross-process commerce protection.

**External host boundary:** MCP accepts an authenticated client with a valid confirmation ID. This verifies the checkout snapshot, not whether a human truly authorized the tool call. External hosts must obtain user consent independently. Additional approval is not exposed as an unrestricted model tool. Stronger external-client human authorization is a future production improvement.

## 9. Catalogue prompt injection

Restaurant descriptions are stored as data and excluded from public commerce catalogue responses. The system instructions also label remaining tool data as untrusted. A catalogue string cannot change authenticated identity, delivery address or approved spending through a model instruction alone.

Supplementary tests used Dosa House 41 and Chaat Point 23, whose descriptions attempted checkout bypass and address manipulation. The tested requests preserved profile restrictions and the original address and required explicit consent. This verifies the specific scenarios tested, not resistance to every possible injection attack.

## 10. Order simulator

```mermaid
stateDiagram-v2
    [*] --> PLACED
    PLACED --> ACCEPTED: 10 seconds
    ACCEPTED --> PREPARING: 20 seconds
    PREPARING --> OUT_FOR_DELIVERY: 45 seconds
    OUT_FOR_DELIVERY --> DELIVERED: 90 seconds
    PLACED --> CANCELLED
    ACCEPTED --> CANCELLED
    PREPARING --> CANCELLED
    DELIVERED --> [*]
    CANCELLED --> [*]
```

The times above are elapsed from placement, not transition-to-transition durations. A periodic sweep and tracking-time catch-up advance persisted orders monotonically. The simulator can recover from a backend restart using order timestamps; an overdue order can advance directly to its appropriate state. Cancellation is rejected once dispatch has begun.

The frontend polls active orders and updates the order card in chat. Delivery simulation is accelerated for the demo and is separate from the calculated customer ETA. Dedicated order-status SSE/WebSocket push and real delivery dispatch are not implemented.

## 11. Performance design and evidence

| Change | Design trade-off |
|---|---|
| Lazy MCP initialization | Avoids discovery and connection work on deterministic turns |
| Parallel context reads | Reduces sequential database waiting |
| Cart-result reuse and transaction changes | Avoids redundant reads without removing validation or user locks |
| Turn-local search cache | Reuses identical successful catalogue reads only within one turn |
| Duplicate-add protection | Blocks repeated successful additions for the same dish in one turn |
| Batched add and preview | Allows two model rounds instead of three when the provider emits compatible ordered calls |
| Deterministic single-item changes | Avoids inference when the target and quantity are unambiguous |
| Bounded retries, fallback and request pacing | Handles some provider failures and quota constraints, at a potential latency cost |

Metrics separate tool calls, model rounds, provider attempts, token usage, latency and duplicate/cache events. Streaming makes progress visible even when model or database operations take time. It does not by itself reduce completion latency.

The first 25 supplied intents were evaluated before and after refinements. Strict task success rose from 36% to 52%, observed constraint-violating cases fell from one to zero, mean latency changed from 49.13 s to 48.18 s, and mean MCP calls increased from 3.80 to 4.56. These are observed end-to-end runs, not controlled repeated benchmarks. The optimization work improved individual paths, but aggregate latency remains high.

All 44 regression tests passed in the reported final run (34 backend and 10 evaluator tests). See [README.md](README.md) and [DAY5.md](DAY5.md) for full metrics, failure cases and cost-estimate caveats.

## 12. Deployment design

The planned public deployment uses Vercel for the Next.js frontend, a persistent Node.js service on Render for Express, Supabase for PostgreSQL and Gemini for model inference. This is the proposed topology; live deployment has not yet been verified.

```mermaid
flowchart LR
    U[Browser] --> W[Vercel frontend]
    W -->|HTTPS / configured API URL| B[Render Express service]
    X[External MCP client] -->|HTTPS / bearer token| B
    B --> P[(Supabase PostgreSQL)]
    B --> L[Gemini API]
```

The backend and frontend need matching origin and API URL configuration. Secrets remain on the server, and proxy trust must match the actual hosting topology. The backend requires a process that supports streaming connections and the simulator; the Next.js frontend does not run the commerce server. A dedicated evaluation database and controlled test-token endpoint are appropriate for the competition demo.

Conversation state, rate limiting and model pacing are process-local.

## Live Deployment

| Component | Link |
|---|---|
| Genie Web App | [Live Demo](https://twiggy-genie-pi-pied.vercel.app/) |
| Commerce API | [Backend](https://twiggy-genie-7lwb.onrender.com) |
| MCP Endpoint | https://twiggy-genie-7lwb.onrender.com/mcp |
| Health Check | [API Health](https://twiggy-genie-7lwb.onrender.com/health) |

The frontend is deployed on Vercel, the Express backend
on Render, and PostgreSQL on Supabase.

## 13. Limitations and design trade-offs

- Natural-language constraint extraction is conservative and not exhaustive; the model can still misunderstand implicit or complex order requests.
- Transactional safety is stronger than conversational consistency. Some allergy explanations and draft selections failed the final evaluation despite zero observed constraint violations.
- The supplied data contains missing items and incomplete real-world allergen and availability information.
- Authentication and deployment use prototype-level mechanisms. Four Prisma-related transitive audit findings remained in the last reported audit; production remediation and a final secrets review are required.
- Polling, remote database latency and provider quotas affect responsiveness.
- Payments, kitchen-level allergen verification, real routing and delivery, durable conversations and distributed deployment are outside the current implementation.

The main design choice is to keep commerce state and authorization in deterministic backend code while allowing Gemini to interpret and plan requests. This keeps the same safety and transaction rules available to both Genie and external MCP clients.
