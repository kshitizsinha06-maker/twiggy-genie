# Day 2 - Commerce API and Safety Guardrails

On Day 2, I extended the backend built on Day 1 to support restaurant search, menu filtering, cart management, order placement and delivery tracking.

The main focus was to make sure that dietary restrictions, allergies and order confirmations are handled by the backend itself rather than relying on an AI model.

I used the existing Prisma schema and Supabase database. No additional dependencies or database migrations were required.

## Features implemented

- Restaurant search with cuisine, diet, price, rating and spice filters.
- Menu filtering based on user preferences.
- Distance-based delivery ETA.
- Adding, updating, replacing and removing cart items.
- Dietary and allergen validation.
- Budget and spending limit checks.
- Order preview and confirmation.
- Duplicate order prevention.
- Order tracking and cancellation.
- Automated order status simulation.

## Folder structure

```text
apps/server/src/commerce/
├── cart.ts
├── database.ts
├── errors.ts
├── eta.ts
├── guardrails.ts
├── orders.ts
├── restaurants.ts
├── routes.ts
├── schemas.ts
└── simulator.ts
```

I kept the commerce logic separate from the Express routes so that the same functions can be reused by the MCP server later.

## API endpoints

All commerce endpoints require a valid bearer token.

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/restaurants` | Search restaurants |
| GET | `/api/restaurants/:id/menu` | Get restaurant menu |
| GET | `/api/cart` | View cart |
| POST | `/api/cart/items` | Add an item |
| PATCH | `/api/cart/items/:dishId` | Update quantity |
| POST | `/api/cart/items/:dishId/replace` | Replace a dish |
| DELETE | `/api/cart/items/:dishId` | Remove an item |
| DELETE | `/api/cart` | Clear cart |
| POST | `/api/orders/preview` | Preview order |
| POST | `/api/orders` | Place order |
| POST | `/api/orders/approve` | Additional spending approval |
| GET | `/api/orders/:id` | Track order |
| POST | `/api/orders/:id/cancel` | Cancel order |

### Search filters

The restaurant and menu APIs support the following query parameters:

| Parameter | Description |
|---|---|
| `city` | User's delivery city |
| `cuisine` | Preferred cuisine |
| `restaurant_name` | Restaurant name |
| `dish_name` | Dish name |
| `diet` | veg, nonveg, jain or eggetarian |
| `allergens` | Comma-separated allergens to exclude |
| `max_price` | Maximum individual dish price |
| `max_total` | Maximum total budget |
| `max_eta` | Maximum delivery time in minutes |
| `min_rating` | Minimum restaurant and dish rating |
| `min_spice` | Minimum spice level |
| `max_spice` | Maximum spice level |
| `limit` | Number of results |

Spice levels range from 0 to 5. Restaurant and dish name searches are case-insensitive.

Search automatically respects the user's saved dietary preferences and allergens. Additional request-specific constraints need to be passed when adding items to the cart or previewing an order.

## Delivery ETA

I used the Haversine formula to calculate the distance between the user's address and the restaurant.

```text
Travel time = (Distance / 20) × 60
Delivery ETA = Preparation time + Travel time
```

The assumed delivery speed is 20 km/h, and travel time is rounded up to the nearest minute.

For multiple dishes from the same restaurant, the longest preparation time is used, assuming the dishes are prepared in parallel.

This is an estimated delivery time, not live traffic-based routing.

## Safety guardrails

One of the main requirements of this project is preventing unsafe or unwanted orders. I implemented these checks directly in the commerce layer.

### Dietary restrictions

| Diet | Allowed dishes |
|---|---|
| Vegetarian | Vegetarian dishes |
| Jain | Vegetarian and Jain-friendly dishes |
| Eggetarian | Vegetarian and egg-based dishes |
| Non-vegetarian | All diet categories |

Allergen restrictions are checked separately from diet preferences.

The backend rejects dishes containing allergens excluded by the user, even if the dish otherwise matches their diet.

### Cart validation

Before adding or updating an item, the backend checks:

- User's dietary preferences.
- Excluded allergens.
- Restaurant availability.
- Delivery city.
- Budget and delivery time constraints.
- Spice preferences.

Request-specific restrictions are preserved throughout the cart session. They cannot override stricter restrictions from the user's profile.

Clearing the cart or completing checkout resets these request-specific constraints.

### Prompt injection protection

Some restaurant descriptions in the dataset contain prompt injections.

Since restaurant descriptions are not required for ordering, I excluded them from the search and menu responses. Catalogue information is treated as data rather than instructions.

## Order confirmation

An order cannot be placed directly from the cart. The user must first generate an order preview.

```text
Add items to cart
        |
        v
Validate cart
        |
        v
Preview order
        |
        v
Generate confirmation ID
        |
        v
User confirms
        |
        v
Place order
```

Each confirmation ID:

- Belongs to a specific user.
- Expires after five minutes.
- Is linked to the current cart and order preview.
- Becomes invalid if the cart or profile changes.
- Can only be used once.

I also used PostgreSQL transactions and per-user locking to prevent duplicate orders caused by simultaneous checkout requests.

### Additional spending approval

An additional approval is required when the order total exceeds ₹2,000 or the user's default profile budget.

The first placement request returns `ADDITIONAL_APPROVAL_REQUIRED` without creating an order.

After a separate user approval, the confirmation can be acknowledged through `/api/orders/approve`, followed by another placement request.

An explicit spending limit cannot be bypassed through additional approval.

## Order lifecycle

The order simulator automatically updates the order status based on its creation time.

| Status | Time after placement |
|---|---|
| PLACED | Immediately |
| ACCEPTED | 10 seconds |
| PREPARING | 20 seconds |
| OUT_FOR_DELIVERY | 45 seconds |
| DELIVERED | 90 seconds |

These timings are accelerated for demonstration purposes and are independent of the calculated delivery ETA.

Orders can be cancelled before reaching `OUT_FOR_DELIVERY`.

Order information is stored in PostgreSQL, so the simulator can recover the correct status after a server restart.

## Running locally

Start the backend from the project root:

```bash
npm run dev:server
```

The API runs at `http://localhost:4000`.

Make sure the Day 1 database migration and dataset seeding have already been completed.

## Testing the commerce API

I tested the endpoints using PowerShell on Windows with my Supabase database.

### 1. Create an evaluation user

```powershell
$base = "http://localhost:4000"

$profile = @{
    diet = "veg"
    allergens = @("peanut")
    city = "Bengaluru"
    budget = 500
} | ConvertTo-Json

$eval = Invoke-RestMethod `
    -Method Post `
    -Uri "$base/api/eval/token" `
    -ContentType "application/json" `
    -Body $profile

$headers = @{
    Authorization = "Bearer $($eval.token)"
}
```

### 2. Search for a matching dish

I used the following scenario from the project brief:

> Order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian.

```powershell
$results = Invoke-RestMethod `
    -Uri "$base/api/restaurants?diet=veg&allergens=peanut&max_total=300&max_eta=30&min_spice=4" `
    -Headers $headers

$results.restaurants |
    Select-Object name, rating, min_eta_minutes

$dish = $results.restaurants[0].matching_dishes[0]
```

### Search results

The API returned four matching restaurants:

| Restaurant | Rating | Minimum ETA |
|---|---:|---:|
| Sweet Corner 85 | 4.6 | 20 min |
| Dosa Junction 97 | 3.8 | 26 min |
| Dosa Co 25 | 3.6 | 26 min |
| Tadka Cafe 73 | 4.6 | 28 min |

The selected dish was:

| Property | Result |
|---|---|
| Dish | Mysore Masala Dosa (Regular) |
| Dish ID | D2114 |
| Restaurant | Sweet Corner 85 |
| Price | ₹272 |
| Diet | Vegetarian |
| Spice level | 4/5 |
| Listed allergens | None |
| Preparation time | 12 minutes |
| Travel time | 8 minutes |
| Delivery ETA | 20 minutes |

The dish matched all the requested constraints based on the dataset.

### 3. Retrieve the menu

```powershell
$menu = Invoke-RestMethod `
    -Uri "$base/api/restaurants/$($dish.restaurant_id)/menu" `
    -Headers $headers

$menu.dishes |
    Select-Object id, name, price, veg_type, eta_minutes
```

### 4. Add the dish to the cart

```powershell
$addBody = @{
    dish_id = $dish.id
    quantity = 1
    constraints = @{
        diet = "veg"
        allergens = @("peanut")
        max_total = 300
        max_eta = 30
        min_spice = 4
    }
} | ConvertTo-Json -Depth 5

$cart = Invoke-RestMethod `
    -Method Post `
    -Uri "$base/api/cart/items" `
    -Headers $headers `
    -ContentType "application/json" `
    -Body $addBody
```

The cart total was ₹272, with an estimated delivery time of 20 minutes and no constraint violations.

### 5. Preview the order

```powershell
$preview = Invoke-RestMethod `
    -Method Post `
    -Uri "$base/api/orders/preview" `
    -Headers $headers `
    -ContentType "application/json" `
    -Body "{}"

$preview |
    Select-Object total, eta_minutes,
    confirmation_id, expires_at,
    requires_additional_approval
```

### 6. Confirm and place the order

```powershell
if ((Read-Host "Place order? Type yes") -eq "yes") {
    $checkout = @{
        confirmation_id = $preview.confirmation_id
    } | ConvertTo-Json

    $order = Invoke-RestMethod `
        -Method Post `
        -Uri "$base/api/orders" `
        -Headers $headers `
        -ContentType "application/json" `
        -Body $checkout

    $order
}
```

The order was successfully created with the status `PLACED`.

### 7. Track the order

```powershell
Invoke-RestMethod `
    -Uri "$base/api/orders/$($order.order_id)" `
    -Headers $headers
```

During testing, I observed the order move from `PLACED` to `PREPARING` and then `OUT_FOR_DELIVERY`.

### 8. Test duplicate order prevention

I tried placing another order using the same confirmation ID.

The backend correctly rejected the request with HTTP 409:

```json
{
  "error": {
    "code": "CONFIRMATION_USED",
    "message": "Confirmation has already been used"
  }
}
```

This confirms that a consumed confirmation ID cannot be reused.

## Automated tests

Run the test suite:

```bash
npm test
```

Build the project:

```bash
npm run build
```

The project contains 10 automated test cases covering authentication, commerce operations and safety checks.

The tests cover:

- Dataset seeding and authentication.
- User and cart isolation.
- Dietary and allergen restrictions.
- Closed restaurant validation.
- Delivery ETA and budget constraints.
- Expired and invalid confirmations.
- Duplicate and concurrent checkout.
- Additional spending approval.
- Cart updates and dish replacement.
- Order lifecycle and cancellation.

## Current limitations

- Delivery time is calculated using distance and an assumed average speed.
- Restaurant availability uses the dataset's `is_open` value.
- Each cart supports one restaurant at a time.
- Delivery fees and taxes are currently set to zero.
- Allergen checks depend on the supplied dataset and do not account for kitchen cross-contamination.
- Payments and deliveries are simulated.
- The confirmation ID validates the checkout state but cannot independently verify human consent. The Genie application will handle explicit user confirmation.
- The evaluation-token endpoint is intended for testing, not unrestricted production use.

Database credentials and JWT secrets are stored in environment variables and are not committed to GitHub. Direct database API access should also be restricted so that clients cannot bypass the commerce layer.

## Next steps

The next step is to build the Twiggy MCP server using the official TypeScript MCP SDK.

The MCP server will reuse the existing commerce functions and authentication system, allowing external AI assistants to search restaurants, manage carts and place confirmed orders without bypassing the backend's safety checks.

MCP integration and the Genie AI agent are not implemented yet.
