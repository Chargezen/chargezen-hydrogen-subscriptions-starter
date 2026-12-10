import { data, Form, Link, useActionData, useLoaderData, useNavigation } from 'react-router';
import type { Route } from './+types/account.subscriptions';
import {
  ChargezenApiError,
  ChargezenSubscriptionsClient,
  chargezenCustomerIdForEmail,
  type Interval,
  type SubscriptionListItem,
  type SwapOptions,
} from '~/lib/chargezen.server';
import { CHARGEZEN_CUSTOMER_EMAIL_QUERY } from '~/graphql/customer-account/ChargezenCustomerEmailQuery';

/**
 * /account/subscriptions : a subscriber portal for a Hydrogen storefront (skeleton 2026.4,
 * React Router 7), shown under the skeleton's /account layout.
 *
 * Who the shopper is comes only from the Customer Account API session: `customerAccount.query`
 * sends signed-out shoppers to log in, and the email on their Shopify account picks the Chargezen
 * customer. Nothing the browser sends chooses the customer; Chargezen itself refuses a
 * subscription that isn't that customer's.
 */

type HydrogenContext = Route.LoaderArgs['context'] | Route.ActionArgs['context'];

const INTERVALS: Interval[] = ['day', 'week', 'month', 'year'];
const NO_STORE = { 'Cache-Control': 'no-store' };

async function signedInCustomer(context: HydrogenContext) {
  const client = new ChargezenSubscriptionsClient(context.env);
  // Redirects to the Shopify login page when the shopper isn't signed in.
  const { data: account, errors } = await context.customerAccount.query<{
    customer: { emailAddress?: { emailAddress?: string | null } | null } | null;
  }>(CHARGEZEN_CUSTOMER_EMAIL_QUERY);
  if (errors?.length || !account?.customer) {
    throw new Response('Could not load your account', { status: 500 });
  }
  const customerId = await chargezenCustomerIdForEmail(client, account.customer.emailAddress?.emailAddress);
  return { client, customerId };
}

export async function loader({ request, context }: Route.LoaderArgs) {
  const { client, customerId } = await signedInCustomer(context);
  // A fresh key each time the forms are rendered. Every form posts it back in a hidden field, so a
  // double click or a resubmitted form reuses it, and the next render gets a new one.
  const formKey = crypto.randomUUID();
  const url = new URL(request.url);

  if (!customerId) {
    return data(
      { formKey, subscriptions: [] as SubscriptionListItem[], nextCursor: null, swapFor: null, swap: null, swapError: null },
      { headers: NO_STORE },
    );
  }

  const page = await client.listSubscriptions(customerId, url.searchParams.get('after') ?? undefined);
  const subscriptions = page.active_subscriptions.filter((s) => s.subscription_ref.type === 'customer_subscription_contract');

  // ?swap=<subscription id> opens the swap panel for one of the listed subscriptions.
  const swapFor = url.searchParams.get('swap');
  let swap: SwapOptions | null = null;
  let swapError: string | null = null;
  if (swapFor && subscriptions.some((s) => s.subscription_ref.id === swapFor)) {
    try {
      swap = await client.getSwapOptions(customerId, swapFor);
    } catch (error) {
      if (!(error instanceof ChargezenApiError)) throw error;
      swapError = customerMessage(error);
    }
  }

  return data(
    { formKey, subscriptions, nextCursor: page.has_more ? page.next_cursor ?? null : null, swapFor, swap, swapError },
    { headers: NO_STORE },
  );
}

export async function action({ request, context }: Route.ActionArgs) {
  const { client, customerId } = await signedInCustomer(context);
  if (!customerId) throw new Response('No subscriptions found for this account', { status: 404 });

  const form = await request.formData();
  const field = (name: string) => String(form.get(name) ?? '').trim();
  const intent = field('intent');
  const subscriptionId = field('subscriptionId');
  const formKey = field('idempotencyKey');
  if (!/^\d+$/.test(subscriptionId) || !/^[A-Za-z0-9-]{8,64}$/.test(formKey)) {
    return data({ ok: false as const, error: 'Reload the page and try again.' }, { status: 400 });
  }
  // Scoped to this customer and change, so one shopper's key can never replay another's change.
  const idempotencyKey = `portal:${customerId}:${intent}:${subscriptionId}:${formKey}`;

  try {
    switch (intent) {
      case 'pause':
        await client.pause(customerId, subscriptionId, idempotencyKey, field('resumeOn') || undefined);
        break;
      case 'resume':
        await client.resume(customerId, subscriptionId, idempotencyKey);
        break;
      case 'skip_next':
        await client.skipNext(customerId, subscriptionId, idempotencyKey, field('nextChargeAt'));
        break;
      case 'update_frequency': {
        const interval = field('interval') as Interval;
        const intervalCount = Number(field('intervalCount'));
        if (!INTERVALS.includes(interval) || !Number.isInteger(intervalCount) || intervalCount < 1) {
          return data({ ok: false as const, error: 'Choose how often to deliver.' }, { status: 400 });
        }
        await client.updateFrequency(customerId, subscriptionId, idempotencyKey, interval, intervalCount);
        break;
      }
      case 'swap_product':
        // The replacement's price, currency and quantity as the shopper saw them in the swap panel.
        // Chargezen re-checks them and refuses with 409 if they changed.
        await client.swapProduct(customerId, subscriptionId, idempotencyKey, [
          {
            line_id: field('lineId'),
            variant_id: field('variantId'),
            expected_unit_price: field('unitPrice'),
            currency: field('currency'),
            expected_quantity: Number(field('quantity')),
          },
        ]);
        break;
      default:
        return data({ ok: false as const, error: 'That change is not supported.' }, { status: 400 });
    }
  } catch (error) {
    if (!(error instanceof ChargezenApiError)) throw error;
    const keyProblem = error.status === 401 || error.status === 403;
    return data({ ok: false as const, error: customerMessage(error) }, { status: keyProblem || error.status >= 500 ? 503 : error.status });
  }

  return { ok: true as const, intent, subscriptionId };
}

/** Chargezen's messages are written for people, except the ones about the store's own API key. */
function customerMessage(error: ChargezenApiError) {
  if (error.status === 401 || error.status === 403) {
    console.error('Chargezen API key problem', error.status, error.code, error.message);
    return 'Subscriptions are unavailable right now. Please try again later.';
  }
  return error.message;
}

export default function AccountSubscriptions() {
  const { formKey, subscriptions, nextCursor, swapFor, swap, swapError } = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const busy = useNavigation().state !== 'idle';

  const hidden = (subscriptionId: string, intent: string) => (
    <>
      <input type="hidden" name="intent" value={intent} />
      <input type="hidden" name="subscriptionId" value={subscriptionId} />
      <input type="hidden" name="idempotencyKey" value={formKey} />
    </>
  );

  return (
    <section>
      <h2>Subscriptions</h2>
      {result && !result.ok ? <p role="alert">{result.error}</p> : null}
      {result?.ok && result.intent === 'pause' ? (
        // Paused subscriptions leave the active list, so offer the undo here.
        <Form method="post">
          {hidden(result.subscriptionId, 'resume')}
          Subscription paused. <button disabled={busy}>Undo</button>
        </Form>
      ) : null}

      {subscriptions.length === 0 ? <p>You have no active subscriptions.</p> : null}

      {subscriptions.map((subscription) => {
        const id = subscription.subscription_ref.id;
        return (
          <article key={id}>
            <h3>
              {(subscription.items ?? []).map((item) => `${item.quantity ?? 1} × ${item.product_title ?? 'Item'}`).join(', ')}
            </h3>
            <p>
              {subscription.recurring_total} {subscription.currency_code}, every {subscription.billing_interval_count}{' '}
              {subscription.billing_interval}
              {subscription.next_charge_at ? `; next order ${subscription.next_charge_at.slice(0, 10)}` : ''}
            </p>

            <Form method="post">
              {hidden(id, 'pause')}
              <label>
                Resume on (optional) <input type="date" name="resumeOn" />
              </label>{' '}
              <button disabled={busy}>Pause</button>
            </Form>

            {subscription.next_charge_at ? (
              <Form method="post">
                {hidden(id, 'skip_next')}
                <input type="hidden" name="nextChargeAt" value={subscription.next_charge_at} />
                <button disabled={busy}>Skip next order</button>
              </Form>
            ) : null}

            <Form method="post">
              {hidden(id, 'update_frequency')}
              Every <input type="number" name="intervalCount" min={1} defaultValue={subscription.delivery_interval_count ?? 1} />{' '}
              <select name="interval" defaultValue={subscription.delivery_interval?.toLowerCase() ?? 'month'}>
                {INTERVALS.map((interval) => (
                  <option key={interval} value={interval}>
                    {interval}(s)
                  </option>
                ))}
              </select>{' '}
              <button disabled={busy}>Change frequency</button>
            </Form>

            <Link to={`?swap=${id}`}>Swap a product</Link>

            {swap?.subscription.subscription_ref.id === id ? (
              <div>
                {swap.subscription.lines.map((line) => (
                  <div key={line.line_id}>
                    <h4>Replace {line.product_title}</h4>
                    {line.replacements.length === 0 ? <p>No replacements are offered for this item.</p> : null}
                    {line.replacements.map((option) => (
                      <Form method="post" key={option.variant_id}>
                        {hidden(id, 'swap_product')}
                        <input type="hidden" name="lineId" value={line.line_id} />
                        <input type="hidden" name="variantId" value={option.variant_id} />
                        <input type="hidden" name="unitPrice" value={option.unit_price} />
                        <input type="hidden" name="currency" value={option.currency} />
                        <input type="hidden" name="quantity" value={option.quantity} />
                        {option.title} {option.variant_title}: {option.quantity} × {option.unit_price} {option.currency}{' '}
                        <button disabled={busy || option.available_for_sale === false}>Swap to this</button>
                      </Form>
                    ))}
                  </div>
                ))}
              </div>
            ) : null}
            {swapError && swapFor === id ? <p role="alert">{swapError}</p> : null}
          </article>
        );
      })}

      {nextCursor ? <Link to={`?after=${encodeURIComponent(nextCursor)}`}>More subscriptions</Link> : null}
    </section>
  );
}
