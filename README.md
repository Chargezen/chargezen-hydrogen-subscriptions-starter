# Chargezen Shopify Hydrogen Subscriptions Starter

A subscriber portal for a headless Shopify Hydrogen storefront, built on the Chargezen Subscriptions REST API (`https://api.chargezen.com/v1/customers/{customer_id}/subscriptions/...`). Signed-in shoppers can list their active subscriptions, pause them (and undo), skip the next order, change how often they're delivered, and swap a product for one of the replacements the store offers.

Chargezen Subscriptions is a flat **US$99/mo** (US$990/yr) on Shopify Advanced or **US$199/mo** (US$1,990/yr) on Shopify Plus, with 0% commission on your subscription revenue.

The files target the Hydrogen skeleton from `npm create @shopify/hydrogen@latest` (Hydrogen 2026.4, React Router 7). They are meant to be copied into your storefront; this repo is not an app by itself.

| File | What it does |
|---|---|
| `app/routes/account.subscriptions.tsx` | `/account/subscriptions`: loader, action and page, under the skeleton's `/account` layout. |
| `app/lib/chargezen.server.ts` | Server-only API client and the customer lookup. |
| `app/graphql/customer-account/ChargezenCustomerEmailQuery.ts` | Customer Account API query for the signed-in shopper's email. |
| `app/chargezen-env.d.ts` | Adds the variables below to Hydrogen's `Env` type. |

## Environment variables (`.env.example`)

| Variable | Required | API key scope | Description |
|---|---|---|---|
| `CHARGEZEN_KEY_ID` | Yes | — | The API key's key ID (`ekid_...`), sent as `X-Chargezen-Key-Id`. |
| `CHARGEZEN_API_KEY` | Yes | `workspace:read`, `subscriptions:write` | The API key's secret (`esk_...`), sent as `Authorization: Bearer`. Server-only; never give it a `PUBLIC_` prefix. |
| `CHARGEZEN_API_BASE_URL` | No | — | Defaults to `https://api.chargezen.com/v1`. |

Create the key in Chargezen **Settings > API keys**. The key ID and the secret are shown once, when you create it; copy both. The key acts for the teammate who created it, so that teammate needs permission to view and manage subscriptions.

On Oxygen, set the variables in the storefront's environment settings; locally, put them in `.env` for `shopify hydrogen dev`. Hydrogen loaders and actions read them from `context.env` (there is no `process.env` on Oxygen).

## Quickstart

```bash
npm create @shopify/hydrogen@latest -- --path my-storefront
git clone https://github.com/Chargezen/chargezen-hydrogen-subscriptions-starter.git
cp -R chargezen-hydrogen-subscriptions-starter/app/. my-storefront/app/
cd my-storefront
cat ../chargezen-hydrogen-subscriptions-starter/.env.example >> .env   # then fill in the key ID and secret
npm run codegen
npm run typecheck
npm run dev
```

Customer accounts must be set up for the storefront (see Shopify's Hydrogen customer account docs). Then sign in and open `/account/subscriptions`, and add a link to it in the account menu (`app/routes/account.tsx`).

### How the portal knows who the shopper is

The portal never takes a customer id from the browser. On every request it:

1. Asks the Customer Account API for the signed-in shopper's email (`context.customerAccount.query`, which sends signed-out shoppers to the Shopify login page).
2. Looks that email up with `GET /customers?query=<email>` and keeps the customer whose email matches exactly. No match shows "no active subscriptions"; more than one match is refused rather than guessed.
3. Uses that customer's `customer_ref.id` in every subscriptions call. Chargezen refuses a subscription that doesn't belong to that customer with `404 SUBSCRIPTION_NOT_FOUND`.

### Idempotency

Every change is a `POST` with an `Idempotency-Key` header. The loader makes a new key each time it renders the forms and puts it in a hidden field; the action prefixes it with the customer, the change and the subscription. A double click or a resubmitted form reuses the key; the next render gets a new one.

### Calling the API directly

```bash
# Find the customer
curl "https://api.chargezen.com/v1/customers?query=ada@example.com" \
  -H "X-Chargezen-Key-Id: $CHARGEZEN_KEY_ID" \
  -H "Authorization: Bearer $CHARGEZEN_API_KEY"

# List their active subscriptions (customer_ref.id from the search)
curl "https://api.chargezen.com/v1/customers/<customer_id>/subscriptions" \
  -H "X-Chargezen-Key-Id: $CHARGEZEN_KEY_ID" \
  -H "Authorization: Bearer $CHARGEZEN_API_KEY"

# Pause one; reuse the same Idempotency-Key to retry
curl -X POST "https://api.chargezen.com/v1/customers/<customer_id>/subscriptions/<subscription_id>/pause" \
  -H "X-Chargezen-Key-Id: $CHARGEZEN_KEY_ID" \
  -H "Authorization: Bearer $CHARGEZEN_API_KEY" \
  -H "Idempotency-Key: pause-<subscription_id>-2026-12-10" \
  -H "Content-Type: application/json" \
  -d '{}'
```

To swap a product, read `GET .../subscriptions/<id>/swap_options` and send one of its replacements to `POST .../subscriptions/<id>/swap_product` with the price, currency and quantity it listed:

```json
{"replacements":[{"line_id":"gid://shopify/SubscriptionLine/...","variant_id":"4567","expected_unit_price":"24.00","currency":"USD","expected_quantity":1}]}
```

## Docs

- Hydrogen guide: https://chargezen.com/subscriptions/connect/shopify-hydrogen ([Markdown](https://chargezen.com/subscriptions/connect/shopify-hydrogen.md))
- Subscriptions REST API: https://chargezen.com/docs/subscriptions/api ([Markdown](https://chargezen.com/docs/subscriptions/api.md))
- Migrating from Recharge: https://chargezen.com/subscriptions/migrations/migrate-from-recharge
- Claude Code MCP: `claude mcp add --transport http subscriptions https://mcp.chargezen.com/mcp/subscriptions`
- Agent skills: `npx skills add Chargezen/skills`

## Troubleshooting

- **Native subscriptions only.** The REST API serves native Chargezen subscriptions on Shopify subscription contracts. Subscriptions billed through Recharge or Stripe are not served at all: they don't appear in the list and can't be changed here.
- **Active subscriptions only in the list.** A paused subscription leaves the list, so the portal offers "Undo" right after pausing.
- **Idempotency-Key is required** on every `POST`; without it Chargezen answers `422 IDEMPOTENCY_KEY_REQUIRED`.
- **Errors** come back as `{"error": {"code", "message", "failure"}}`, where `failure` says whether retrying can help:
  - `401`: the key ID or secret is missing or wrong (both headers are required).
  - `403`: `API_KEY_SCOPE_REQUIRED` (the key lacks `workspace:read` or `subscriptions:write`) or `PERMISSION_REQUIRED` (the key's teammate can't view or manage subscriptions, or lost access).
  - `404`: `CUSTOMER_NOT_FOUND` or `SUBSCRIPTION_NOT_FOUND` (not this customer's, or not a native subscription).
  - `409`: the change doesn't fit the subscription's current state, for example `SUBSCRIPTION_SWAP_PRICE_CHANGED` when a replacement's price changed since the shopper saw it.
  - `422`: the request itself is invalid, for example `IDEMPOTENCY_KEY_REQUIRED` or a bad swap.
  - `503`: Chargezen couldn't reach Shopify or establish the subscription; try again later.

## Honest scope note

A small store that wants a free or very cheap starting point may do better with **Shopify Subscriptions** (Shopify's free app) or a low-cost app such as **Appstle**. For subscriptions outside Shopify entirely, look at **Ordergroove**. Chargezen Subscriptions fits stores on Shopify Advanced or Plus where a flat monthly price with 0% commission costs less than a percentage of subscription revenue.

## License

MIT — see [LICENSE](LICENSE).
