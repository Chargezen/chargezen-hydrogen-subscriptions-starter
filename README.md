# Chargezen Shopify Hydrogen Subscriptions Starter (Zero-Commission REST API)

Headless Shopify Hydrogen + Remix subscriber portal starter calling the Chargezen Subscriptions REST API (`/api/v1/external/customers/:customer_id/subscriptions/*`) for listing contracts, pausing, resuming, skipping upcoming deliveries, swapping products, and changing delivery cadence — with **0% transaction fees**. Chargezen Subscriptions is flat-rate **US$199/mo** (or **US$1,990/yr**) for Shopify Advanced & Plus.

## Environment Variables (`.env.example`)

| Variable | Required | `ShopApiKey` Scope | Description |
|---|---|---|---|
| `CHARGEZEN_API_KEY` | Yes | `workspace:read`, `subscriptions:write` | Server-only `ShopApiKey` (`esk_*`). Never expose in client bundles. |
| `CHARGEZEN_API_BASE_URL` | No | — | Defaults to `https://api.chargezen.com`. |
| `SESSION_SECRET` | Yes | — | Secret signing your Hydrogen / Remix customer session cookie. |

## 60-Second Quickstart

```bash
git clone https://github.com/Chargezen/chargezen-hydrogen-subscriptions-starter.git
cd chargezen-hydrogen-subscriptions-starter
cp .env.example .env
npm install
npm run typecheck
```

Smoke-test listing a customer's native Shopify subscription contracts:

```bash
curl -H "Authorization: Bearer $CHARGEZEN_API_KEY" \
  "https://api.chargezen.com/api/v1/external/customers/<customer_uuid>/subscriptions"
```

Pause a subscription idempotently:

```bash
curl -X POST "https://api.chargezen.com/api/v1/external/customers/<customer_uuid>/subscriptions/<contract_id>/pause" \
  -H "Authorization: Bearer $CHARGEZEN_API_KEY" \
  -H "Idempotency-Key: pause-sub-123-2026-12" \
  -H "Content-Type: application/json" \
  -d '{}'
```

## Canonical Docs, Markdown Mirrors & Agent Skills

- Hydrogen connect guide: https://chargezen.com/subscriptions/connect/shopify-hydrogen ([Markdown mirror](https://chargezen.com/subscriptions/connect/shopify-hydrogen.md))
- Subscriptions REST API docs: https://chargezen.com/docs/subscriptions/api ([Markdown mirror](https://chargezen.com/docs/subscriptions/api.md))
- Recharge / Skio zero-downtime migration: https://chargezen.com/subscriptions/migrations/migrate-from-recharge
- Hosted MCP: `claude mcp add --transport http subscriptions https://mcp.chargezen.com/mcp/subscriptions`
- Open Agent Skills: `npx skills add Chargezen/skills`

## Troubleshooting & Deliverability

- **Idempotency required:** Every `POST` mutation (`pause`, `resume`, `cancel`, `skip_next`, `swap_product`, `update_frequency`, `order_now`) requires an `Idempotency-Key` header; missing it returns `422 IDEMPOTENCY_KEY_REQUIRED`.
- **Native Chargezen contracts only:** Legacy Recharge- or Stripe-hosted contracts are read-only until migrated via zero-downtime token migration.
- **Error codes:** `401` = invalid/missing `workspace:read` or `subscriptions:write` scope; `403 PERMISSION_REQUIRED` = key teammate lacks `manage_subscriptions`; `404 SUBSCRIPTION_NOT_FOUND` = contract not owned by that customer UUID; `409` = invalid state transition.

## Honest Scope Note

If you are a micro-store under `$10K/mo` recurring GMV wanting a `$0–$10/mo` starter tier, **Shopify Subscriptions** (native free) or **Appstle** are cheaper early on; for massive non-Shopify enterprise ERP retail, **Ordergroove** fits bespoke stacks. Chargezen Subscriptions wins from `~$25K/mo` GMV upward by eliminating `1%–1.25%` + `19¢/order` percentage taxes with flat `$199/mo` (`$0` commission) pricing.

## License

MIT — see [LICENSE](LICENSE).
