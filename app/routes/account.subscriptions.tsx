import type { ActionFunctionArgs, LoaderFunctionArgs } from '@remix-run/node';
import { json } from '@remix-run/node';
import { ChargezenSubscriptionsClient } from '../lib/chargezen.server';

/**
 * Hydrogen / Remix route: /account/subscriptions
 * Bind `customerUuid` strictly from your authenticated Shopify Customer Account / passwordless session.
 */
function authenticatedCustomerUuid(request: Request): string {
  // Replace with your verified Shopify Customer Account API session lookup.
  const uuid = request.headers.get('x-verified-customer-uuid')?.trim();
  if (!uuid) throw new Response('Unauthorized', { status: 401 });
  return uuid;
}

function clientFromEnv() {
  return new ChargezenSubscriptionsClient({
    CHARGEZEN_API_KEY: process.env.CHARGEZEN_API_KEY || '',
    CHARGEZEN_API_BASE_URL: process.env.CHARGEZEN_API_BASE_URL,
  });
}

export async function loader({ request }: LoaderFunctionArgs) {
  const customerUuid = authenticatedCustomerUuid(request);
  const client = clientFromEnv();
  const page = await client.listSubscriptions(customerUuid);
  return json({ subscriptions: page });
}

export async function action({ request }: ActionFunctionArgs) {
  const customerUuid = authenticatedCustomerUuid(request);
  const form = await request.formData();
  const intent = String(form.get('intent') || '');
  const subscriptionId = String(form.get('subscriptionId') || '');
  const idempotencyKey = String(form.get('idempotencyKey') || `portal-${intent}-${subscriptionId}-${Date.now()}`);
  const client = clientFromEnv();

  switch (intent) {
    case 'pause':
      return json(await client.pause(customerUuid, subscriptionId, idempotencyKey, String(form.get('resumeOn') || '') || undefined));
    case 'resume':
      return json(await client.resume(customerUuid, subscriptionId, idempotencyKey));
    case 'skip_next':
      return json(await client.skipNext(customerUuid, subscriptionId, idempotencyKey, String(form.get('nextChargeAt') || '')));
    case 'update_frequency':
      return json(
        await client.updateFrequency(
          customerUuid,
          subscriptionId,
          idempotencyKey,
          String(form.get('interval') || 'month') as 'day' | 'week' | 'month' | 'year',
          Number(form.get('intervalCount') || 1),
        ),
      );
    default:
      return json({ error: `Unsupported action intent: ${intent}` }, { status: 400 });
  }
}
