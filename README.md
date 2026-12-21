# Twiggy Genie — Day 1

A TypeScript npm-workspaces foundation for the Twiggy competition project. Day 1 includes PostgreSQL schema + migrations, dataset seed, signup/login, JWT bearer verification and profile/test-token routes. The catalogue is stored but search, commerce operations, MCP and the Genie agent are intentionally not implemented until subsequent days.

## Prerequisites
- Node.js 22.13+ (use an LTS release), npm, Git, VS Code
- Docker Desktop (easy local PostgreSQL), or your own Supabase/Neon development PostgreSQL database.
- For Windows, run the examples in a VS Code PowerShell terminal.

## Project structure
```
apps/server/
  prisma/schema.prisma       # database models and enums
  prisma/migrations/          # checked-in initial migration
  prisma/seed.ts              # validate and seed original dataset
  src/config.ts               # validate environment
  src/db.ts                   # shared PrismaClient
  src/profile.ts              # profile validation and normalization
  src/password.ts             # scrypt password hashing
  src/auth.ts                 # issue/verify JWT, authenticated identity
  src/app.ts                  # Express routes, validation and errors
  src/index.ts                # server startup and shutdown
  tests/auth.test.ts          # real DB + HTTP integration tests
apps/web/app/                 # minimal Next.js starter; Genie UI on Day 4
data/                         # private input JSON, ignored by Git
compose.yaml                  # local PostgreSQL 16
package.json                  # root workspace scripts
```

## Step 1 — Open the folder and install dependencies

Extract the ZIP. Open the extracted twiggy-genie folder (the one containing package.json), then run:

```powershell
node -v
npm -v
npm ci
```

Prisma is deliberately pinned to 6.19.3 to keep this schema and migration workflow consistent. Do not upgrade Prisma major versions mid-project. The included lockfile pins the transitive dependency graph.

## Step 2 — Start PostgreSQL

### Option A — Docker Desktop

Launch Docker Desktop, then from the project root:

```powershell
docker compose up -d
docker compose ps
```

Wait until postgres is healthy. The database listens on 127.0.0.1:5432. The credentials in compose.yaml are development-only, not suitable for production.

### Option B — Hosted PostgreSQL (no Docker)

Create a dedicated development database in Neon or Supabase. Copy the provider's PostgreSQL connection string for Prisma migrations; prefer a direct connection or a session pooler if the direct host is unreachable. Do not use a transaction-pooled connection for migrations. Use the provider's required SSL settings. Never use a production database for these tests.

## Step 3 — Configure environment

```powershell
Copy-Item apps/server/.env.example apps/server/.env
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Open apps/server/.env and replace JWT_SECRET with the random string printed by the command. If using hosted PostgreSQL, replace DATABASE_URL with your private connection string. Keep ENABLE_EVAL_TOKEN=true for this synthetic competition environment. Do not commit .env.

For Git Bash/macOS/Linux, use `cp apps/server/.env.example apps/server/.env` instead.

## Step 4 — Generate client, apply migration, seed and verify

From the root:
```powershell
npm run db:generate
npm run db:deploy
npm run db:seed
npm run db:studio
```

The checked-in initial migration creates all models. For later schema edits, create new migrations on a dev database: `npm run db:migrate -w @twiggy/server -- --name change_description`. Do not edit a migration after applying it to a shared database.

The starter ZIP already includes the original restaurants.json, dishes.json and intents.json in data/. If cloned from Git, obtain the competition dataset separately and put these files in data/. The seed validates 120 unique restaurants and 3,000 unique dishes, 25 per restaurant, plus foreign keys and fields. It preserves original IDs, and running it twice does not duplicate records. It intentionally does not overwrite existing operational data; use a new database for a clean seed. The actual dataset contains spice levels 0 through 5; 0 is preserved as supplied.

Expected output:
```text
Seed complete: 120 restaurants, 3000 dishes.
```

Studio typically opens at http://localhost:5555. Check Restaurant, Dish and the ID values R001 and D0001. Stop Studio with Ctrl+C before proceeding.

## Step 5 — Start the server and frontend

Terminal 1:
```powershell
npm run dev:server
```
Terminal 2:
```powershell
npm run dev:web
```

API: http://localhost:4000
Web shell: http://localhost:3000

The frontend is only the starter page, not an authentication UI or Genie chat yet.

## Step 6 — Test authentication with PowerShell

In a third terminal:

```powershell
$base = 'http://localhost:4000'
Invoke-RestMethod "$base/health"

$signupBody = @{
  email = 'student@example.com'
  password = 'change-this-dev-password'
  profile = @{
    address = 'Test address, Bengaluru'
    city = 'Bengaluru'
    latitude = 12.9716
    longitude = 77.5946
    diet = 'veg'
    allergens = @('peanut')
    budget = 500
  }
} | ConvertTo-Json -Depth 5
$signup = Invoke-RestMethod -Method Post -Uri "$base/api/auth/signup" -ContentType 'application/json' -Body $signupBody
$signup.user

$loginBody = @{ email='student@example.com'; password='change-this-dev-password' } | ConvertTo-Json
$login = Invoke-RestMethod -Method Post -Uri "$base/api/auth/login" -ContentType 'application/json' -Body $loginBody
$headers = @{ Authorization = "Bearer $($login.token)" }
Invoke-RestMethod -Uri "$base/api/profile" -Headers $headers

$patch = @{ diet='jain'; budget=350 } | ConvertTo-Json
Invoke-RestMethod -Method Patch -Uri "$base/api/profile" -Headers $headers -ContentType 'application/json' -Body $patch
```

Use a different email if you rerun signup; duplicate signup correctly returns 409.

## Step 7 — Required automated evaluation endpoint

```powershell
$evalProfile = @{ diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500 } | ConvertTo-Json
$evalUser = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $evalProfile
$evalHeaders = @{ Authorization = "Bearer $($evalUser.token)" }
Invoke-RestMethod -Uri "$base/api/profile" -Headers $evalHeaders
```

POST /api/eval/token returns exactly {"token":"..."} and creates a fresh isolated user, profile and cart per call. It accepts veg, jain, eggetarian and nonveg. Missing budget defaults to 500 to accommodate sample intents. City centre coordinates are **synthetic approximations**, not live user location. Evaluation accounts have no real credentials or payments and their JWT expires after 24 hours. Normal user tokens expire after one hour.

The same bearer verifier is ready to be reused for the MCP endpoint on Day 3. /mcp does not exist yet. The evaluation endpoint is intentionally public when enabled to match the contract, rate-limited, and should be disabled on any real production environment.

## Step 8 — Automated tests

From the project root against the **seeded dev/test database** (never a live database):

```powershell
npm test
npm run build
```

The tests verify seed counts and IDs, signup, hashed passwords, login, invalid credentials, duplicate email, profile update, preview invalidation via cart version, isolated eval accounts and carts, bearer verification and invalid profile rejection. Tests create random users and remove them when finished. ENABLE_EVAL_TOKEN must be true.

## HTTP endpoints (Day 1)

| Method | Path | Auth |
|---|---|---|
| GET | /health | None |
| POST | /api/auth/signup | None |
| POST | /api/auth/login | None |
| GET | /api/profile | Bearer |
| PATCH | /api/profile | Bearer |
| POST | /api/eval/token | None, if enabled |

Validation errors return 400, authentication errors 401, duplicate email 409.

## Security choices and limitations

- Passwords are salted with random 16-byte salt and hashed using Node's scrypt with N=32768, r=8, p=3 (one OWASP-recommended configuration). Hashes are never returned by routes.
- HS256 signed JWTs enforce issuer, audience, expiry and the user's database identity.
- Carts are created in the same database transaction as accounts.
- Profile updates increment the cart version so Day 2 can reject stale previews. Day 2 must still validate the cart's actual contents after any profile change.
- Unknown allergen labels are rejected, not silently dropped. The catalogue does not certify cross-contact safety.
- Raw restaurant descriptions are untrusted; preserve as data but do not send them to the agent.
- Rate limits are in memory for one instance. No password reset, email verification, token refresh, logout revocation, distributed rate limits or OAuth flow on Day 1. Add those before a real public consumer release. Use HTTPS in deployment.
- Cart operations, order placement, high-value approvals and safety rules still need implementation on Day 2; Prisma models alone do not enforce the complete commerce contract.

## Step 9 — Publish your code

After the brief unlocks, create a NEW EMPTY PUBLIC GitHub repository. Then run:

```powershell
git init
git add .
git status
git commit -m "Day 1: database, seed and authentication"
git branch -M main
git remote add origin https://github.com/YOUR_USERNAME/twiggy-genie.git
git push -u origin main
```

Verify .env, node_modules and data/*.json are not staged. Do not distribute the contest dataset publicly unless permitted. The included .gitignore intentionally excludes it. Evaluators will need the dataset available privately during deployment/seeding.

## Day 1 completion checklist

- [ ] Public repo created after unlock
- [ ] PostgreSQL connected
- [ ] Migration applied
- [ ] 120 restaurants, 3000 dishes seeded
- [ ] Signup and login work
- [ ] Profile GET and PATCH work
- [ ] /api/eval/token creates isolated accounts
- [ ] Tests pass and builds compile

## Starter verification

The provided starter was checked with Node.js 24.24.0 on Linux and a temporary embedded PostgreSQL 19 test instance. The initial migration applied, both seed runs returned 120 restaurants and 3,000 dishes, all three HTTP/database integration test cases passed, and the Express TypeScript and Next.js production builds compiled. Docker Compose and Windows-specific setup have not been executed in that test environment; the commands above are provided for your machine.
