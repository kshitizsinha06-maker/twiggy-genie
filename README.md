# Twiggy Genie

Twiggy Genie is an AI-assisted food ordering project built using TypeScript, Express, Next.js, Prisma and PostgreSQL.

The goal is to allow users to search for food, manage their carts and place orders through natural-language conversations while respecting dietary preferences, allergies, budgets and delivery constraints.

## Day 1 - Database and Authentication

On Day 1, I focused on setting up the project structure, connecting the database, importing the provided dataset and implementing user authentication.

## Tech stack

| Technology | Purpose |
|---|---|
| TypeScript | Backend and frontend development |
| Node.js | Backend runtime |
| Express.js | REST API |
| Next.js | Frontend |
| PostgreSQL | Database |
| Supabase | Database hosting |
| Prisma ORM | Database queries and migrations |
| JWT | User authentication |
| Zod | Input validation |
| Git and GitHub | Version control |

I used npm workspaces to manage the frontend and backend within a single repository.

## Project structure

```text
twiggy-genie/
├── apps/
│   ├── server/
│   │   ├── prisma/
│   │   │   ├── schema.prisma
│   │   │   ├── migrations/
│   │   │   └── seed.ts
│   │   ├── src/
│   │   │   ├── app.ts
│   │   │   ├── auth.ts
│   │   │   ├── config.ts
│   │   │   ├── db.ts
│   │   │   ├── index.ts
│   │   │   ├── password.ts
│   │   │   └── profile.ts
│   │   └── tests/
│   │       └── auth.test.ts
│   └── web/
│       └── app/
├── data/
├── compose.yaml
├── package.json
└── README.md
```

This was the initial project structure before the commerce and MCP modules were added.

## Getting started

### Prerequisites

- Node.js 22.13 or later
- npm
- Git
- PostgreSQL or a Supabase account

I developed and tested the project on Windows using VS Code and PowerShell.

### 1. Install dependencies

Clone the repository and open the project directory.

```powershell
npm ci
```

The project uses Prisma 6.19.3. The dependency versions are maintained through the package lockfile.

### 2. Database setup

I used Supabase to host the PostgreSQL database instead of running PostgreSQL locally.

Create a Supabase project and copy its PostgreSQL connection string from the database connection settings.

A direct connection or session pooler connection can be used for Prisma migrations.

#### Alternative: Local PostgreSQL

The repository also includes a Docker Compose configuration for running PostgreSQL locally.

```powershell
docker compose up -d
docker compose ps
```

The local database runs on port 5432.

### 3. Environment variables

Create the backend environment file:

```powershell
Copy-Item apps/server/.env.example apps/server/.env
```

Generate a JWT secret:

```powershell
node -e "console.log(require('node:crypto').randomBytes(48).toString('hex'))"
```

Update the values in `apps/server/.env`:

```env
DATABASE_URL="your-postgresql-connection-string"
JWT_SECRET="your-generated-secret"
ENABLE_EVAL_TOKEN=true
```

The evaluation endpoint is enabled for competition testing.

The `.env` file is excluded from Git to avoid exposing database credentials and authentication secrets.

### 4. Database migration and seeding

Run the following commands from the project root:

```powershell
npm run db:generate
npm run db:deploy
npm run db:seed
```

The seed script validates the supplied dataset before inserting records into the database.

The dataset files should be placed inside the `data/` directory:

```text
data/
├── restaurants.json
├── dishes.json
└── intents.json
```

These files are excluded from Git and need to be obtained separately.

### Dataset summary

| Data | Count |
|---|---:|
| Restaurants | 120 |
| Dishes | 3,000 |
| Dishes per restaurant | 25 |
| Evaluation intents | 40 |

The original restaurant and dish IDs are preserved during seeding. Running the seed script again does not create duplicate records.

Spice levels are stored on a scale of 0 to 5, as provided in the dataset.

To inspect the database:

```powershell
npm run db:studio
```

Prisma Studio is available at `http://localhost:5555`.

## Database models

The Prisma schema contains the following models:

| Model | Purpose |
|---|---|
| User | Account and authentication information |
| Profile | Address, diet, allergens and budget |
| Restaurant | Restaurant information |
| Dish | Menu items and dietary information |
| Cart | User's active cart |
| CartItem | Items added to a cart |
| Confirmation | Order confirmation details |
| Order | Placed orders |
| OrderItem | Items included in an order |

The schema was designed to support the commerce and order management features planned for Day 2.

## Running the application

Start the backend:

```powershell
npm run dev:server
```

Start the frontend in a separate terminal:

```powershell
npm run dev:web
```

| Service | URL |
|---|---|
| Backend API | http://localhost:4000 |
| Frontend | http://localhost:3000 |
| Prisma Studio | http://localhost:5555 |

At the end of Day 1, the frontend was a basic Next.js starter page. The main Genie interface is planned for a later stage.

## Authentication

I implemented JWT-based authentication for user signup, login and protected API routes.

Passwords are hashed using Node.js scrypt before being stored in the database.

Each user has a separate profile and cart. Protected endpoints use the authenticated user's identity rather than accepting a user ID directly from the request.

### API endpoints

| Method | Endpoint | Authentication |
|---|---|---|
| GET | `/health` | No |
| POST | `/api/auth/signup` | No |
| POST | `/api/auth/login` | No |
| GET | `/api/profile` | Bearer token |
| PATCH | `/api/profile` | Bearer token |
| POST | `/api/eval/token` | No, when enabled |

### User profile

Each user profile stores:

- Delivery address and city.
- Latitude and longitude.
- Dietary preference.
- Allergens to avoid.
- Default spending budget.

Supported dietary preferences are `veg`, `jain`, `eggetarian` and `nonveg`.

## Testing the API

I tested the authentication endpoints using PowerShell.

### Health check

```powershell
$base = "http://localhost:4000"

Invoke-RestMethod "$base/health"
```

### User signup

```powershell
$signupBody = @{
    email = "student@example.com"
    password = "change-this-dev-password"
    profile = @{
        address = "Test address, Bengaluru"
        city = "Bengaluru"
        latitude = 12.9716
        longitude = 77.5946
        diet = "veg"
        allergens = @("peanut")
        budget = 500
    }
} | ConvertTo-Json -Depth 5

$signup = Invoke-RestMethod `
    -Method Post `
    -Uri "$base/api/auth/signup" `
    -ContentType "application/json" `
    -Body $signupBody

$signup.user
```

Use a different email address when repeating the signup test.

### User login

```powershell
$loginBody = @{
    email = "student@example.com"
    password = "change-this-dev-password"
} | ConvertTo-Json

$login = Invoke-RestMethod `
    -Method Post `
    -Uri "$base/api/auth/login" `
    -ContentType "application/json" `
    -Body $loginBody

$headers = @{
    Authorization = "Bearer $($login.token)"
}
```

### Retrieve profile

```powershell
Invoke-RestMethod `
    -Uri "$base/api/profile" `
    -Headers $headers
```

### Update profile

```powershell
$patch = @{
    diet = "jain"
    budget = 350
} | ConvertTo-Json

Invoke-RestMethod `
    -Method Patch `
    -Uri "$base/api/profile" `
    -Headers $headers `
    -ContentType "application/json" `
    -Body $patch
```

## Evaluation endpoint

The competition requires an endpoint that creates a fresh user for each evaluation.

```http
POST /api/eval/token
```

Example request:

```json
{
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500
}
```

Response:

```json
{
    "token": "<jwt-token>"
}
```

Each request creates a new user, profile and cart. This keeps evaluation sessions isolated from each other.

If no budget is provided, the default value is ₹500.

Evaluation accounts use synthetic delivery addresses and approximate city coordinates. They are intended only for testing.

Normal user tokens expire after one hour, while evaluation tokens expire after 24 hours.

### Testing the evaluation endpoint

```powershell
$evalProfile = @{
    diet = "veg"
    allergens = @("peanut")
    city = "Bengaluru"
    budget = 500
} | ConvertTo-Json

$evalUser = Invoke-RestMethod `
    -Method Post `
    -Uri "$base/api/eval/token" `
    -ContentType "application/json" `
    -Body $evalProfile

$evalHeaders = @{
    Authorization = "Bearer $($evalUser.token)"
}

Invoke-RestMethod `
    -Uri "$base/api/profile" `
    -Headers $evalHeaders
```

## Security

The following security measures were included in the initial backend:

- Passwords are hashed using scrypt with a randomly generated salt.
- JWT signatures, expiry, issuer and audience are verified.
- Password hashes are never returned in API responses.
- Each user's cart and profile are isolated.
- User input is validated before database operations.
- Unknown allergen labels are rejected.
- Profile updates invalidate existing checkout previews through cart versioning.
- Authentication and evaluation endpoints have rate limiting.
- Database credentials and JWT secrets are excluded from version control.

Restaurant descriptions are considered untrusted data because some entries in the supplied dataset contain prompt injections.

The evaluation endpoint should only be enabled in development and competition evaluation environments.

## Development issues

### Supabase database connection

During the initial database setup, Prisma returned a `P1001` error because it could not connect to the direct database host.

I resolved this by switching to Supabase's session pooler connection string.

After updating the connection string, the migration and dataset seeding completed successfully.

### Prisma build error on Windows

I also encountered an `EPERM` error while regenerating the Prisma client during the build.

The Prisma engine DLL was being used by a running Node.js process. Stopping the development servers before running the build resolved the issue.

## Automated tests

Run the tests against a seeded development database:

```powershell
npm test
```

Build the project:

```powershell
npm run build
```

The Day 1 tests cover:

- Dataset counts and original IDs.
- User signup and login.
- Password hashing.
- Invalid credentials and duplicate accounts.
- Profile updates.
- Evaluation account isolation.
- Bearer token verification.
- Invalid profile rejection.

### Day 1 results

| Check | Result |
|---|---|
| Supabase connection | Passed |
| Prisma migration | Passed |
| Restaurant seeding | 120 restaurants |
| Dish seeding | 3,000 dishes |
| User signup | Passed |
| User login | Passed |
| Profile retrieval | Passed |
| Evaluation token generation | Passed |
| Automated tests | 3/3 passed |
| Backend build | Passed |
| Frontend build | Passed |

## Current limitations

At the Day 1 stage:

- Password reset and email verification are not implemented.
- Token refresh and logout revocation are not implemented.
- Rate limiting is maintained in memory.
- Allergen information depends on the supplied dataset.
- Restaurant search and commerce operations are not yet implemented.
- MCP and the Genie agent are not yet integrated.

## Development roadmap

| Day | Focus |
|---|---|
| Day 1 | Database, dataset seeding and authentication |
| Day 2 | Commerce API, safety guardrails and order management |
| Day 3 | Remote MCP server and tool integration |
| Day 4 | Genie AI agent and frontend |
| Day 5 | Evaluation, deployment and final documentation |

## Development documentation

- Day 1: Database and authentication
- [Day 2: Commerce API and safety guardrails](DAY2.md)

Further implementation details will be added as development progresses.