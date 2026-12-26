# Twiggy Genie

An AI-powered food ordering application that connects natural-language conversations to a typed commerce API through the Model Context Protocol (MCP). Genie helps users discover restaurants, select dishes, manage carts, review exact order totals and track simulated deliveries while respecting dietary preferences, allergens and spending limits.

**Repository:** [twiggy-genie](https://github.com/kshitizsinha06-maker/twiggy-genie)

**Live demo:** 

| Component | Link |
|---|---|
| Genie Web App | [Live Demo](https://twiggy-genie-pi-pied.vercel.app/) |
| Commerce API | [Backend](https://twiggy-genie-7lwb.onrender.com) |
| MCP Endpoint | https://twiggy-genie-7lwb.onrender.com/mcp |
| Health Check | [API Health](https://twiggy-genie-7lwb.onrender.com/health) |

Test Login Credentials:
Email: test@gmail.com
Password: test@123

The frontend is deployed on Vercel, the Express backend
on Render, and PostgreSQL on Supabase.

This is a competition prototype using a supplied synthetic catalogue. It does not process payments or dispatch real deliveries.

## Highlights

- 120 restaurants and 3,000 dishes across six cities: Bengaluru, Mumbai, Delhi, Chennai, Hyderabad and Pune.
- Authenticated, user-isolated profiles, carts and orders.
- Twelve typed MCP tools served over Streamable HTTP.
- Gemini-powered multi-turn chat with streaming responses, visible tool execution and a live cart.
- Backend-enforced dietary, allergen, spending and ETA constraints.
- Explicit order previews, single-use confirmation IDs and additional spending approval.
- Accelerated order simulation, tracking and cancellation.
- Resumable evaluation framework with 25 completed intents and 44 passing automated tests.

## Architecture

```mermaid
flowchart TD
    U[User] --> W[Next.js web application]
    W -->|Authenticated HTTP / NDJSON| A[Express API]
    A --> G[Genie agent]
    G <-->|Model reasoning| L[Gemini API]
    G -->|Authenticated MCP client| M[MCP server /mcp]
    X[External MCP host] -->|Bearer token / Streamable HTTP| M
    M --> C[Commerce services]
    A --> C
    C --> S[Validation and checkout guardrails]
    S --> P[Prisma / PostgreSQL]
    T[Order simulator] --> P
```

The Genie agent and external MCP clients use the same commerce services. Business rules live in the backend rather than relying on model instructions alone. Genie controls checkout authorization outside the model's callable tool set. External MCP hosts must obtain genuine user consent before invoking checkout tools.

See `ARCHITECTURE.md` for the detailed design.

## Technology stack

| Layer | Technology |
|---|---|
| Frontend | Next.js, React, TypeScript |
| Backend | Node.js, Express, TypeScript |
| Database | PostgreSQL (Supabase in development), Prisma 6.19.3 |
| Authentication | JWT bearer tokens, scrypt password hashing |
| MCP | Official TypeScript SDK, Streamable HTTP |
| Validation | Zod 4 |
| Model | Google Gemini native streaming REST API |
| Testing | Node.js test runner, HTTP and database integration tests |
| Repository | npm workspaces |

## Project structure

```text
apps/
  server/
    prisma/             # Schema, migrations and dataset seed
    src/
      commerce/         # Search, carts, checkout, guardrails, simulator
      mcp/              # Authenticated MCP transport and tools
      genie/            # Agent, model adapter, constraints and streaming routes
      app.ts            # Express application
      auth.ts           # Authentication
      config.ts         # Environment validation
    tests/              # Backend integration and regression tests
  web/                  # Next.js application
data/                   # Supplied catalogue and intent JSON files
scripts/
  evaluate.mjs          # Resumable evaluation runner
  evaluation/           # Scoring and evaluator tests
eval-results/           # Baseline and final evaluation evidence
compose.yaml            # Local PostgreSQL option
DAY2.md                 # Commerce and Guardrails
DAY3.md                 # MCP Integration
DAY4.md                 # Genie Frontend
DAY5.md                 # Evaluation and optimization development log
```

## Getting started

### Prerequisites

- Node.js 22.13 or newer (compatible LTS recommended), npm and Git.
- PostgreSQL: Docker Desktop for local development, or a dedicated hosted database.
- A Gemini API key and access to a compatible Gemini model for live chat.
- The original competition dataset: `restaurants.json`, `dishes.json` and `intents.json`.

Commands below use PowerShell on Windows. On macOS/Linux, use `cp` instead of `Copy-Item`.

### 1. Clone and install

```powershell
git clone https://github.com/kshitizsinha06-maker/twiggy-genie.git
cd twiggy-genie
npm ci
```

### 2. Configure PostgreSQL

For local PostgreSQL:

```powershell
docker compose up -d
docker compose ps
```

Alternatively, use a dedicated Supabase PostgreSQL database. Use the provider's direct or session-pooler connection string for migrations and its required SSL settings. Do not run integration tests against a production database.

### 3. Configure environment variables

```powershell
Copy-Item apps/server/.env.example apps/server/.env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Set `JWT_SECRET` to the generated value and configure the database and model credentials in `apps/server/.env`.

| Server variable | Purpose / example |
|---|---|
| `DATABASE_URL` | Private PostgreSQL connection string |
| `JWT_SECRET` | Strong randomly generated signing secret |
| `PORT` | `4000` locally |
| `WEB_ORIGIN` | `http://localhost:3000` locally |
| `MCP_ALLOWED_ORIGINS` | Additional permitted MCP origins, if required |
| `ENABLE_EVAL_TOKEN` | `true` for isolated competition evaluation; otherwise `false` |
| `TRUST_PROXY_HOPS` | `0` locally; configure according to actual deployment topology |
| `GEMINI_API_KEY` | Private Gemini API key |
| `GEMINI_MODEL` | `gemini-3.5-flash` (evaluation label; verify provider availability) |
| `GEMINI_FALLBACK_MODELS` | Optional comma-separated compatible fallback models |
| `GEMINI_MAX_RETRIES` | `1` |
| `GEMINI_REQUEST_INTERVAL_MS` | `12500` |
| `GEMINI_MAX_ROUNDS` | `6` |

Create `apps/web/.env.local` with:

```dotenv
NEXT_PUBLIC_API_URL=http://localhost:4000
```

Never commit real `.env` files, API keys, database credentials or signing secrets. Keep only sanitized examples in version control.

### 4. Migrate and seed

Place the original dataset JSON files in `data/`. If the dataset is not included in the clone, obtain it from the competition organizers; the seed requires the original catalogue.

```powershell
npm run db:generate
npm run db:deploy
npm run db:seed
```

Expected seed counts: 120 restaurants and 3,000 dishes. Original catalogue IDs are preserved.

### 5. Run the application

Terminal 1:

```powershell
npm run dev:server
```

Terminal 2:

```powershell
npm run dev:web
```

- Web application: http://localhost:3000
- Commerce API: http://localhost:4000
- Health check: http://localhost:4000/health
- MCP endpoint: http://localhost:4000/mcp

### Demo access

Create an account using the signup screen. A suggested synthetic test profile is Bengaluru, vegetarian, peanut allergy and a ₹500 default budget. Use a unique email and a development-only password. No shared account credentials are required.
For eg: Username: xyz@gmail.com
        Password: xyz@1234

Try:

- `Order something spicy under 300 that arrives in 30 minutes, no peanuts, I am vegetarian.`
- `Something nice.` (fresh conversation)
- `Recommend vegetarian lunch options.`
- `Make it two.` (with a single-item cart)
- `Preview my cart.`

Review the exact preview and explicitly confirm to place a simulated order. Quantity increases that exceed an existing explicit spending limit are rejected.

## HTTP API

Protected routes require `Authorization: Bearer <token>`.

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/health` | API and database health |
| POST | `/api/auth/signup` | Register user and profile |
| POST | `/api/auth/login` | Authenticate user |
| GET / PATCH | `/api/profile` | Read or update profile |
| POST | `/api/eval/token` | Create isolated evaluation identity, when enabled |
| GET | `/api/restaurants` | Filter restaurants and matching dishes |
| GET | `/api/restaurants/:id/menu` | Restaurant menu |
| GET | `/api/cart` | View cart |
| POST | `/api/cart/items` | Add item |
| PATCH / DELETE | `/api/cart/items/:dishId` | Update quantity or remove item |
| POST | `/api/cart/items/:dishId/replace` | Replace item atomically |
| DELETE | `/api/cart` | Clear cart |
| POST | `/api/orders/preview` | Validate cart and create confirmation |
| POST | `/api/orders` | Place order using confirmation |
| POST | `/api/orders/approve` | Record additional spending approval |
| GET | `/api/orders/:id` | Track order |
| POST | `/api/orders/:id/cancel` | Cancel eligible order |
| POST | `/api/genie/chat` | Stream agent events |
| GET | `/api/genie/orders` | List user orders |
| GET | `/api/genie/orders/:id` | Read order status |
| POST | `/api/genie/orders/:id/cancel` | Cancel order from Genie UI |
| POST | `/mcp` | Authenticated MCP Streamable HTTP |

Health, signup, login and the enabled evaluation-token route do not require a bearer token.

## MCP integration

The MCP server uses authenticated stateless Streamable HTTP. Tool inputs and successful structured outputs are validated. The authenticated identity determines cart and order ownership; tools do not accept arbitrary user identities.

| Tool | Purpose |
|---|---|
| `search_restaurants` | Search catalogue using supported filters |
| `get_menu` | Retrieve filtered restaurant menu |
| `add_to_cart` | Add a dish and quantity |
| `view_cart` | Read current cart and constraints |
| `preview_order` | Generate validated preview and confirmation ID |
| `place_order` | Place order with valid confirmation |
| `track_order` | Retrieve order status |
| `cancel_order` | Cancel eligible order |
| `update_cart_item` | Change quantity |
| `replace_cart_item` | Replace a dish |
| `remove_from_cart` | Remove a dish |
| `clear_cart` | Empty cart |

### Test with MCP Inspector

With the backend running and `ENABLE_EVAL_TOKEN=true` in an isolated test environment:

```powershell
$base = 'http://localhost:4000'
$profile = @{diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500} | ConvertTo-Json
$eval = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile
$token = $eval.token
npx @modelcontextprotocol/inspector@2.20.0 --cli "$base/mcp" --transport http --protocol-era legacy --method tools/call --tool-name view_cart --header "Authorization: Bearer $token"
```

The evaluation endpoint returns `{ "token": "..." }` and creates a fresh isolated user, profile and cart. Supported diets are `veg`, `jain`, `eggetarian` and `nonveg`. Evaluation coordinates are synthetic city-centre approximations.

External hosts must support remote MCP and bearer authentication. Compatibility with every commercial AI assistant has not been independently verified. Additional spending approval is handled by the host/REST approval flow, not by a standalone MCP approval tool.

## Safety and checkout

- Dietary and allergen constraints are validated by commerce services, including during checkout. Catalogue allergen labels are not a guarantee against kitchen cross-contact.
- Explicit spending limits remain hard constraints across cart mutations. The saved profile budget is a soft preference that triggers additional approval when exceeded.
- Orders above ₹2,000 also require additional approval.
- Confirmation IDs expire after five minutes, are single-use and are tied to the authenticated user and validated cart snapshot. Cart or profile changes invalidate stale confirmations.
- Per-user database transaction locks and atomic confirmation consumption protect against concurrent duplicate checkout and inconsistent cart mutations.
- Genie requires explicit user confirmation before placing an order. A separate confirmation is required for additional spending. External hosts are responsible for collecting actual consent; possession of a bearer token and confirmation ID alone does not prove human consent.
- Closed restaurants are excluded from eligible ordering. Raw adversarial restaurant descriptions are excluded from public catalogue tool responses.
- ETA is estimated from preparation time and distance-based travel time, not live traffic.

The simulator advances orders through `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`. Cancellation is allowed before dispatch, subject to current order status. The web UI polls order status; dedicated SSE order tracking is not implemented.

## Evaluation

The evaluator exercises the real Genie API with fresh users and independent conversations. It checks structured cart and order outcomes against the original catalogue, supplies synthetic consent only after validating a preview, and records tool calls, latency and token metrics. Review cases are not counted as passes.

### Baseline vs final (first 25 of 40 supplied intents)

| Metric | Baseline | Final |
|---|---:|---:|
| Completed | 25/25 | 25/25 |
| Passed | 9 | 13 |
| Failed | 9 | 5 |
| Needs human review | 7 | 7 |
| Strict success rate | 36% | 52% |
| Constraint-violating cases | 1 | 0 |
| Mean MCP calls | 3.80 | 4.56 |
| Mean end-to-end latency | 49.13 s | 48.18 s |
| Estimated model cost | $0.00 | $0.00 |

Strict success improved by 16 percentage points. No constraint violations were observed in the final sample; this does not establish universal safety. Mean latency improved by approximately 1.95%, while tool usage increased by 20%. The internal success, latency and tool-count targets were not all met.

The final model label was `gemini-3.5-flash`. Zero cost is an estimate using zero input/output pricing rates, not verified provider billing. Fallback pricing and unreported provider usage may differ. Latency includes token creation, chat, checkout and evaluator verification, excluding inter-case delay.

The remaining failures include absent catalogue items, incomplete allergy explanations and inconsistent draft preparation. Supplementary live tests verified two-step checkout above ₹2,000 and resistance to specific adversarial catalogue descriptions. Those tests do not change the official scores.

### Reproduce evaluation

Use a seeded test database and running backend with evaluation tokens enabled. Keep model configuration and scoring criteria fixed throughout the run.

```powershell
node scripts/evaluate.mjs --model gemini-3.5-flash --limit 25 --batch 3 --out eval-results/reproduction --input-rate 0 --output-rate 0
```

Repeat until all 25 cases complete. The checkpoint resumes progress. Use actual applicable pricing rates instead of zero for paid usage. Provider quotas can interrupt evaluation.

```powershell
node scripts/evaluate.mjs --model gemini-3.5-flash --limit 25 --out eval-results/reproduction --report-only --input-rate 0 --output-rate 0
```

Evidence directories: `eval-results/day5-baseline/` and `eval-results/day5-final/`. See [DAY5.md](DAY5.md) for detailed findings and optimization history. Review evaluation artifacts for sensitive data before publishing them.

## Automated tests

```powershell
npm test
npm run build
```

Run against a seeded development/test database with evaluation tokens enabled. On Windows, stop development servers before regenerating Prisma or building if a locked Prisma DLL causes an EPERM error.

| Suite | Passed |
|---|---:|
| Authentication | 3/3 |
| Commerce | 7/7 |
| MCP | 5/5 |
| Genie | 19/19 |
| Evaluation framework | 10/10 |
| Total | 44/44 |

The final regression run reported zero failures, skips or cancellations. The final production build should be verified before deployment.

## Development history and AI assistance

The project was developed over five stages: database/authentication, commerce and guardrails, MCP integration, Genie/frontend, and evaluation/performance optimization. See the day-specific development logs for implementation details.

ChatGPT,Claude was used as an AI-assisted development tool for refinement, debugging, test design, performance analysis and documentation. I integrated changes into the project and ran local builds, regression tests, MCP Inspector checks and live application workflows. The reported evaluation results are from actual runs, not generated example metrics.