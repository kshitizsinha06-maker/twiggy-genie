# Day 2 — Commerce and deterministic safety

This update extends the Day 1 workspace. It uses the existing Prisma models and Supabase database, with no new packages or migrations. It does not implement MCP or an LLM yet.

## Apply the update on Windows

1. Stop the Day 1 server and Prisma Studio with Ctrl+C. Commit/backup any Day 1 changes.
2. Download the Day 2 patch ZIP. From the existing twiggy-genie folder (the folder that contains the root package.json), run:
   ```powershell
   Expand-Archive -Path "$HOME\Downloads\twiggy-genie-day2-patch.zip" -DestinationPath . -Force
   ```
   Change the ZIP path if your browser saved it somewhere else. The patch contains apps/server/src/app.ts, index.ts, the new commerce folder, the server package.json (only the test script changed), the new commerce tests and this guide. It does NOT contain .env, data, Prisma migrations, tsconfig.json, or .git.
3. Verify `Test-Path .\apps\server\src\commerce\routes.ts` returns True.
4. Keep the working Session Pooler DATABASE_URL and JWT_SECRET. Ensure ENABLE_EVAL_TOKEN=true for local evaluation.
5. Build and test with development servers stopped:
   ```powershell
   npm run build
   npm test
   ```
   No new migration or seed is required if Day 1 was successful. The integration tests require a seeded **development** database and enabled eval endpoint; they create and clean up synthetic test users/orders only. Cloud latency may make the tests slower than the local verification.
6. Start the backend:
   ```powershell
   npm run dev:server
   ```
   Use another terminal for the following examples.

## Architecture and files

- `commerce/schemas.ts`: typed filter, cart mutation and checkout inputs (reusable by MCP).
- `commerce/eta.ts`: Haversine distance and estimated travel time.
- `commerce/guardrails.ts`: profile diet and allergen rules, merged request restrictions, restaurant availability.
- `commerce/restaurants.ts`: search and menus, no raw description in output.
- `commerce/cart.ts`: ownership-scoped cart mutations, atomic replacement, totals and constraint validation.
- `commerce/database.ts`: per-user PostgreSQL transaction lock; shared by profile changes and cart/checkout operations.
- `commerce/orders.ts`: five-minute single-use confirmations, extra approval, order placement, tracking and cancellation.
- `commerce/simulator.ts`: persisted accelerated simulator, worker and on-read catch-up.
- `commerce/routes.ts`: HTTP adapter over the commerce functions.
- `commerce/errors.ts`: stable domain error codes.
- `tests/commerce.test.ts`: integration tests using HTTP, Prisma and the real dataset.

## API

All of the routes below require the Day 1 bearer token.

| Method | Path | Body/query |
|---|---|---|
| GET | /api/restaurants | Query filters listed below |
| GET | /api/restaurants/:id/menu | Same query filters; 50 item default |
| GET | /api/cart | None |
| POST | /api/cart/items | dish_id, quantity (default 1), optional constraints |
| PATCH | /api/cart/items/:dishId | quantity, optional constraints |
| POST | /api/cart/items/:dishId/replace | dish_id (replacement), optional quantity and constraints |
| DELETE | /api/cart/items/:dishId | None |
| DELETE | /api/cart | None, reset cart and request constraints |
| POST | /api/orders/preview | {} or optional constraints |
| POST | /api/orders | confirmation_id from preview; may return additional approval required |
| POST | /api/orders/approve | confirmation_id, acknowledge: true (extra approval only) |
| GET | /api/orders/:id | None |
| POST | /api/orders/:id/cancel | {} |

Search query fields: city (same as profile), cuisine, restaurant_name, dish_name (case-insensitive substring), diet, allergens (comma-separated), max_price (item price), max_total (explicit whole cart cap, inclusive), max_eta (minutes), min_rating (both restaurant and dish), min_spice, max_spice (0–5), limit (1–50). Restaurants return up to ten matching dishes each; menu default returns up to 50. Search filters against the logged-in profile. Search is read-only, so the caller must also supply explicit request-level constraints to the first add_to_cart or preview call. Day 3/4 will pass these constraints from the user's request, not from untrusted data.

Cart mutation/preview constraint fields: diet, allergens (array), max_total, max_eta, min_spice, max_spice. The stricter diet, union of exclusions, lower total/ETA and narrower spice ranges carry forward until the cart is cleared or checked out. Atomic replace may revise only spice preference if given new spice limits. The profile restrictions always apply, even if the caller supplies less restrictive values. For a completely new request, clear the cart deliberately. An explicit max_total is never bypassed by an approval; the default profile budget is a soft warning that requires additional acknowledgement. 

## Guided PowerShell test — spicy vegetarian under ₹300 and 30 minutes

Start at the root in a new terminal while the API runs.

```powershell
$base = 'http://localhost:4000'
$profile = @{ diet='veg'; allergens=@('peanut'); city='Bengaluru'; budget=500 } | ConvertTo-Json
$eval = Invoke-RestMethod -Method Post -Uri "$base/api/eval/token" -ContentType 'application/json' -Body $profile
$headers = @{ Authorization = "Bearer $($eval.token)" }
```

Search:
```powershell
$results = Invoke-RestMethod -Uri "$base/api/restaurants?diet=veg&allergens=peanut&max_total=300&max_eta=30&min_spice=4" -Headers $headers
$results.total_matches
$results.restaurants | Select-Object name, rating, min_eta_minutes
$dish = $results.restaurants[0].matching_dishes[0]
$dish | ConvertTo-Json -Depth 5
```

Inspect menu:
```powershell
$menu = Invoke-RestMethod -Uri "$base/api/restaurants/$($dish.restaurant_id)/menu" -Headers $headers
$menu.dishes | Select-Object id, name, price, veg_type, eta_minutes
```

Add:
```powershell
$addBody = @{
  dish_id = $dish.id
  quantity = 1
  constraints = @{
    diet = 'veg'
    allergens = @('peanut')
    max_total = 300
    max_eta = 30
    min_spice = 4
  }
} | ConvertTo-Json -Depth 5
$cart = Invoke-RestMethod -Method Post -Uri "$base/api/cart/items" -Headers $headers -ContentType 'application/json' -Body $addBody
$cart | ConvertTo-Json -Depth 6
```

Preview and **explicitly confirm** a simulated order:
```powershell
$preview = Invoke-RestMethod -Method Post -Uri "$base/api/orders/preview" -Headers $headers -ContentType 'application/json' -Body '{}'
$preview | Select-Object total, eta_minutes, confirmation_id, expires_at, requires_additional_approval
if ((Read-Host 'Place this simulated order? Type yes') -eq 'yes') {
  $checkout = @{ confirmation_id = $preview.confirmation_id } | ConvertTo-Json
  $order = Invoke-RestMethod -Method Post -Uri "$base/api/orders" -Headers $headers -ContentType 'application/json' -Body $checkout
  $order | Select-Object order_id, status, total, etaMinutes
}
```

If you said yes, track it:
```powershell
Invoke-RestMethod -Uri "$base/api/orders/$($order.order_id)" -Headers $headers
```
Repeat the command. The accelerated simulator sets ACCEPTED at 10 seconds, PREPARING at 20, OUT_FOR_DELIVERY at 45 and DELIVERED at 90, using persisted creation timestamps. Actual ETA is separately calculated from prep + distance, not the demo simulation duration. Cancellation is allowed before OUT_FOR_DELIVERY only.

Try reusing the confirmation ID (expected HTTP 409 / CONFIRMATION_USED):
```powershell
Invoke-RestMethod -Method Post -Uri "$base/api/orders" -Headers $headers -ContentType 'application/json' -Body $checkout
```

## Spending approvals

For a total > ₹2,000 OR above the profile's default budget, preview shows approval_reasons and requires_additional_approval=true. No order is created by the first place request; it commits first confirmation and returns HTTP 409 ADDITIONAL_APPROVAL_REQUIRED. After an actual **separate** user approval, send:

```powershell
$ack = @{ confirmation_id=$preview.confirmation_id; acknowledge=$true } | ConvertTo-Json
Invoke-RestMethod -Method Post -Uri "$base/api/orders/approve" -Headers $headers -ContentType 'application/json' -Body $ack
```

Then repeat the place request. The same valid ID must be used. Approval alone never creates an order. Both approvals are invalidated by cart/profile changes or expiration. Day 3 should not give an unrestricted agent the additional approval capability; use a trusted user approval path (e.g. authenticated UI). The HTTP bearer token alone cannot prove a real human approved a request. On Day 4, Genie must gate place_order in application code after the actual confirmation message. Production external clients need a trusted host approval or independent user-facing approval mechanism.

## Safety assumptions and limitations

- The dataset's is_open flag is authoritative for the simulator. open_hours is displayed, not evaluated against the wall clock.
- Haversine distance / 20 km/h rounded up gives travel minutes. Multiple dishes from one restaurant use the longest prep time, assuming parallel prep. Delivery fee and taxes are simulated as zero; there is no payment integration or live routing.
- Food safety is limited to the supplied allergen metadata and diet labels (egg-type items also imply egg). No cross-contact guarantee.
- Raw restaurant descriptions are excluded from API output; all remaining catalogue strings should still be treated as data, never instructions.
- Explicit request constraints persist across mutations. Catalogue and profile are revalidated at preview and placement. A profile edit may make an existing draft invalid; checkout cannot proceed until it is fixed.
- The transaction lock serializes user cart/profile/checkout mutations. Confirmation expiry, user ownership, cart version, exact preview digest and atomic consumption are checked. No duplicate order on replay.
- Cancellation does not involve real payment/refund. Orders are sandbox simulations.
- Use only a dedicated dev/evaluation database. Keep eval token endpoint enabled when required by the tests; disable it for real users in production.
- Since this app uses Prisma from a trusted backend and does not use Supabase's auto-generated Data API, consider disabling the Data API in your dedicated Supabase project. If it remains enabled, verify grants and RLS so direct API clients cannot bypass Twiggy's server-side checks. Never expose database or service-role credentials in Next.js.

## Commit and Day 3 hand-off

After tests pass and build succeeds:

```powershell
git status
git add apps/server DAY2.md
git diff --cached --stat
git commit -m "Day 2: commerce API, safety guardrails and order simulator"
git push
```

Day 3 will map the eight exact MCP tools onto these same functions; no duplication of business logic. The Genie agent and natural-language understanding are not implemented yet.

## Verified implementation

Tested with Node.js 24.24.0 on Linux, a fresh temporary PostgreSQL 19 instance, the original Day 1 migration and all supplied restaurant/dish JSON. All 10 integration/unit test cases passed (3 Day 1 + 7 Day 2), including the requested spicy vegetarian under ₹300/30-minute scenario, cross-user access, direct unsafe cart requests, replay/concurrent checkout, high-value/default-budget checks, request-level restriction persistence, profile changes and swaps. Both production builds succeeded. The lifecycle was verified by advancing only synthetic test-order creation times; actual worker timings are an accelerated demo. Your Windows/Supabase installation must be verified by running the commands above.
