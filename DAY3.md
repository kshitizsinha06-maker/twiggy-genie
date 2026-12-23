# Day 3 - MCP Server and Tool Integration

On Day 3, I extended the existing commerce backend by implementing a Model Context Protocol (MCP) server. The aim was to make Twiggy's food ordering functionality accessible to AI assistants without duplicating the existing business logic.

The MCP server uses the commerce services developed on Day 2, including cart management, dietary restrictions, allergen checks, order confirmation and the order simulator.

## Objectives

- Implement an authenticated MCP server using Streamable HTTP.
- Expose the existing commerce operations as MCP tools.
- Maintain user isolation across tool calls.
- Define typed input and output schemas.
- Enforce existing safety restrictions at the backend level.
- Support cart modifications for multi-turn conversations.
- Verify tool execution using MCP Inspector.

## Technology

The MCP implementation uses the official `@modelcontextprotocol/sdk` TypeScript SDK.

| Technology | Purpose |
|---|---|
| MCP TypeScript SDK | Server implementation and tool registration |
| Streamable HTTP | Communication between MCP clients and the server |
| Express.js | HTTP endpoint and request handling |
| Zod | Tool input and output validation |
| JWT | User authentication |
| Prisma | Database operations |
| PostgreSQL (Supabase) | Persistent storage |
| MCP Inspector | Manual tool testing and debugging |

The existing database schema was sufficient for this implementation. No additional database migrations were required.

## Architecture

The MCP server runs within the existing Express backend alongside the REST API.

```text
External AI Assistant / Genie
             |
             v
     MCP Server (/mcp)
             |
             v
     JWT Authentication
             |
             v
       MCP Tool Layer
             |
             v
      Commerce Services
             |
             v
       Safety Guardrails
             |
             v
          Prisma
             |
             v
    PostgreSQL (Supabase)
```

Both the REST API and MCP server use the same commerce services. This keeps business logic centralized and ensures that the same restrictions apply regardless of how a user interacts with Twiggy.

The MCP layer is responsible for authentication, tool registration, argument validation, response formatting and error handling. Database operations and business rules remain within the commerce layer.

## Project structure

The following files were added to the backend:

```text
apps/server/
├── src/
│   ├── commerce/
│   ├── mcp/
│   │   ├── routes.ts
│   │   ├── tools.ts
│   │   └── output-schemas.ts
│   ├── app.ts
│   ├── auth.ts
│   ├── config.ts
│   └── index.ts
├── tests/
│   ├── auth.test.ts
│   ├── commerce.test.ts
│   └── mcp.test.ts
└── package.json
```

| File | Responsibility |
|---|---|
| `mcp/routes.ts` | MCP transport, request handling and authentication |
| `mcp/tools.ts` | Tool registration and integration with commerce services |
| `mcp/output-schemas.ts` | Structured response schemas |
| `mcp.test.ts` | Automated MCP integration tests |

## MCP endpoint

| Property | Value |
|---|---|
| Endpoint | `/mcp` |
| Local URL | `http://localhost:4000/mcp` |
| Transport | Streamable HTTP |
| Authentication | JWT Bearer token |
| Server name | `twiggy-commerce` |
| Server version | `1.0.0` |
| Connection model | Stateless |

The server authenticates each incoming request. The user identity is obtained from the verified token rather than from tool arguments.

This ensures that an MCP client can only access the cart, profile-related restrictions and orders belonging to the authenticated user.

## MCP tools

A total of 12 tools are implemented, including the eight mandatory tools specified in the problem statement.

### Core tools

| Tool | Description |
|---|---|
| `search_restaurants` | Searches eligible restaurants and dishes using user preferences and filters |
| `get_menu` | Retrieves eligible dishes from a selected restaurant |
| `add_to_cart` | Adds a dish to the active cart after validation |
| `view_cart` | Returns cart items, totals, ETA and applicable restrictions |
| `preview_order` | Validates the cart and generates a confirmation ID |
| `place_order` | Places a simulated order using a valid confirmation ID |
| `track_order` | Retrieves the current status and details of an order |
| `cancel_order` | Cancels an order before it reaches the delivery stage |

### Additional tools

| Tool | Description |
|---|---|
| `update_cart_item` | Changes the quantity of an existing cart item |
| `replace_cart_item` | Replaces an existing dish with another eligible dish |
| `remove_from_cart` | Removes a selected dish from the cart |
| `clear_cart` | Clears the cart and request-specific restrictions |

The additional tools were included to support follow-up requests during conversations with Genie. Users should be able to change quantities, replace dishes or remove items without restarting the entire ordering process.

## Restaurant search

The restaurant search tool supports the following filters:

| Filter | Purpose |
|---|---|
| `city` | Delivery city |
| `cuisine` | Preferred cuisine |
| `restaurant_name` | Restaurant name |
| `dish_name` | Dish name |
| `diet` | Dietary preference |
| `allergens` | Ingredients to exclude |
| `max_price` | Maximum individual dish price |
| `max_total` | Maximum order budget |
| `max_eta` | Maximum delivery time |
| `min_rating` | Minimum rating |
| `min_spice` | Minimum spice level |
| `max_spice` | Maximum spice level |
| `limit` | Maximum number of results |

Search results are filtered against the authenticated user's saved profile and any additional restrictions provided in the request.

Closed restaurants and dishes that violate applicable dietary or allergen restrictions are excluded.

Search itself does not modify the cart. Request-specific restrictions are passed to cart operations and retained throughout the ordering process.

## Input and output validation

Each MCP tool has a defined Zod input schema. Arguments are validated before being passed to the commerce services.

Successful responses also have explicit output schemas. These cover restaurant details, menu items, cart information, order previews and order details.

The schemas help maintain consistent responses and prevent accidental exposure of internal database fields.

Successful tool responses contain both text content and structured content. Structured responses will be useful when integrating Genie, particularly for displaying cart information, order previews and delivery status.

## Authentication and user isolation

The MCP server uses the JWT authentication system implemented on Day 1.

Authentication is handled at the HTTP layer before tool execution. The verified user ID is passed internally to the commerce services.

The implementation does not allow clients to supply arbitrary user IDs through tool arguments.

The existing evaluation token endpoint also works with the MCP server. Each evaluation account has its own profile and cart, allowing independent testing sessions without sharing user data.

## Order confirmation

The order confirmation mechanism from Day 2 is reused by the MCP server.

```text
Search restaurants
        |
        v
    Select dish
        |
        v
    Add to cart
        |
        v
    Preview order
        |
        v
  User confirmation
        |
        v
    Place order
        |
        v
    Track order
```

The `preview_order` tool validates the current cart and generates a confirmation ID containing a reference to the approved cart state.

The confirmation mechanism checks:

- Confirmation ownership.
- Confirmation expiry.
- Cart version.
- Consistency with the original preview.
- Whether the confirmation has already been consumed.
- Current dietary and allergen restrictions.
- Restaurant availability.
- Spending restrictions.

Confirmation IDs expire after five minutes and can only be used successfully once.

Changes to the cart or profile invalidate an existing confirmation.

The MCP tool descriptions instruct clients to obtain explicit user consent before placing an order. However, a confirmation ID alone does not establish that a human approved the purchase. Genie will enforce explicit user confirmation at the application level.

## Spending restrictions

The server distinguishes between an explicit request budget and the default budget stored in a user's profile.

An explicit maximum order budget is treated as a hard restriction and cannot be bypassed through additional approval.

Orders exceeding ₹2,000 or the user's default profile budget require separate acknowledgement.

The MCP server does not expose an unrestricted additional approval tool. Additional spending approval is intended to be handled through a trusted user-facing flow rather than by the AI assistant itself.

## Safety guardrails

All MCP operations reuse the deterministic safety checks implemented on Day 2.

| Scenario | Behaviour |
|---|---|
| Vegetarian user selects non-vegetarian food | Request rejected |
| Dish contains a restricted allergen | Request rejected |
| Restaurant is closed | Request rejected |
| Explicit order budget exceeded | Request rejected |
| Additional spending approval required | Order placement blocked until approved |
| Invalid confirmation ID | Request rejected |
| Expired confirmation ID | Request rejected |
| Previously consumed confirmation ID | Duplicate order prevented |
| Cart modified after preview | Confirmation invalidated |
| Another user's order requested | Access denied |
| Cancellation after dispatch | Request rejected |

These checks are implemented in the backend rather than relying entirely on instructions provided to the AI model.

Allergen checks are based on the supplied dataset. Kitchen cross-contact cannot be verified.

## Prompt injection protection

Some restaurant descriptions in the supplied dataset contain instructions intended to influence AI assistants.

Raw restaurant descriptions are excluded from commerce and MCP responses. Only the fields required for restaurant discovery, menu selection and ordering are exposed.

The MCP server also includes instructions identifying catalogue content as untrusted data.

Removing raw descriptions reduces the attack surface, but it does not guarantee protection against every possible prompt injection. Remaining catalogue fields must also be treated as data rather than instructions.

## Order tracking and cancellation

The MCP server uses the existing accelerated order simulator.

| Order status | Time after placement |
|---|---|
| PLACED | Immediately |
| ACCEPTED | 10 seconds |
| PREPARING | 20 seconds |
| OUT_FOR_DELIVERY | 45 seconds |
| DELIVERED | 90 seconds |

The simulator uses persisted timestamps, allowing order progress to remain consistent across requests.

Cancellation is permitted during the PLACED, ACCEPTED and PREPARING stages. Once an order reaches OUT_FOR_DELIVERY or DELIVERED, cancellation is no longer allowed.

The accelerated simulation is independent of the estimated delivery time shown to the user.

All orders are simulated. No actual restaurant orders or financial transactions take place.

## MCP Inspector testing

I used MCP Inspector v2.20.0 to test the server independently of an AI model.

Both the command-line interface and browser interface were used to verify authenticated communication with the backend.

The Inspector connection used Streamable HTTP with a bearer token generated through the evaluation endpoint.

The initial `view_cart` request returned an empty cart with a valid cart ID, a default budget of ₹500 and no constraint violations. The response included both text and structured content.

This confirmed that the MCP server could authenticate a user, execute a registered tool and retrieve data from the existing database.

### Manual ordering scenario

The ordering workflow was tested using MCP Inspector, covering restaurant discovery, menu retrieval, cart management, order preview, placement and tracking.

The scenario used for testing was based on the food ordering requirements in the problem statement:

> Order something spicy under ₹300 that arrives in 30 minutes, without peanuts, for a vegetarian user.

The relevant constraints were passed through the search and cart tools.

The order was successfully placed and tracked through the simulator until delivery.

## Development issues

### MCP error response validation

During manual testing, I attempted to cancel an order that had already reached the DELIVERED stage.

The cancellation request exposed an issue in the MCP error response format. Instead of displaying the underlying commerce error, Inspector reported an output schema validation error with code `-32602`.

The error response contained a structured error object, while the registered output schema expected a successful order response containing fields such as the order ID, status, total and items.

The error-handling correction separates successful structured responses from failed tool responses.

Successful operations retain their validated structured content, while failed operations use text content with the MCP `isError` flag.

This preserves strict output validation without changing the underlying commerce restrictions.

The issue also highlighted the importance of testing unsuccessful tool calls in addition to successful ordering workflows.

### Accelerated cancellation window

During the initial manual ordering test, the order reached DELIVERED before cancellation could be attempted.

This occurred because the simulator progresses to OUT_FOR_DELIVERY after 45 seconds and completes delivery after 90 seconds.

The simulator timings were retained because they are intentional and allow the complete order lifecycle to be demonstrated within a short period.

## Automated testing

The MCP integration tests extend the authentication and commerce test suites from the previous two days.

The tests cover authenticated MCP communication, tool discovery, commerce operations, user isolation and enforcement of backend restrictions.

### Test results

| Test suite | Passed |
|---|---:|
| Day 1 - Authentication and database | 3/3 |
| Day 2 - Commerce and safety guardrails | 7/7 |
| Day 3 - MCP integration | 5/5 |
| **Total** | **15/15** |

All 15 automated tests passed in my Windows development environment using the Supabase PostgreSQL database.

Both the backend and frontend production builds also completed successfully.

### Manual verification

| Check | Result |
|---|---|
| MCP Inspector CLI connection | Passed |
| MCP Inspector browser connection | Passed |
| Bearer token authentication | Passed |
| Restaurant search | Passed |
| Menu retrieval | Passed |
| Add to cart | Passed |
| View cart | Passed |
| Order preview | Passed |
| Order placement | Passed |
| Order tracking | Passed |
| Order cancellation | Passed |
| Delivered order cancellation restriction | Verified |
| Confirmation replay protection | Verified |
| Error response handling | Verified |

## Security considerations

- Authentication is required for MCP requests.
- User identity is derived from the verified JWT.
- Tool arguments cannot override authenticated user identity.
- Successful tool responses are validated against explicit output schemas.
- Commerce restrictions are enforced independently of the AI model.
- Confirmation IDs are time-limited and single-use.
- Additional spending approval is not exposed as an unrestricted MCP tool.
- Raw restaurant descriptions are excluded from responses.
- Database credentials and authentication secrets are kept outside version control.
- Evaluation accounts remain isolated from other users.

## Current limitations

- The MCP server has been tested locally and has not yet been deployed to a public HTTPS endpoint.
- Authentication currently uses bearer tokens rather than a complete OAuth authorization flow.
- External MCP clients are responsible for obtaining genuine user consent before order placement.
- The Genie conversational agent and frontend are not yet integrated.
- Allergen safety depends on the accuracy of the supplied dataset.
- Delivery and payment operations are simulated.
- Full evaluation against the supplied intent dataset is planned for Day 5.

## Day 3 outcome

By the end of Day 3, the Twiggy commerce backend was accessible through an authenticated MCP server with 12 registered tools.

The existing commerce services, safety guardrails and order simulator were reused without introducing a separate implementation for MCP clients.

The server was tested using automated integration tests and MCP Inspector. The core food ordering workflow was successfully completed through MCP tool calls.

The backend is now ready for integration with Genie.

## Development progress

| Day | Focus | Status |
|---|---|---|
| Day 1 | Database, dataset seeding and authentication | Completed |
| Day 2 | Commerce API, safety guardrails and order simulator | Completed |
| Day 3 | MCP server and tool integration | Completed |
| Day 4 | Genie AI agent and frontend | Pending |
| Day 5 | Evaluation, deployment and final documentation | Pending |

## Next phase

Day 4 will focus on integrating the MCP server with the Genie conversational agent and building the user-facing application.

The planned features include natural-language food ordering, multi-turn conversations, streaming responses, visible tool calls, live cart updates, preference handling and explicit user confirmation before order placement.