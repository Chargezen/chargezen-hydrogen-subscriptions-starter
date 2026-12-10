/**
 * Server-only client for the Chargezen Subscriptions REST API (https://api.chargezen.com/v1),
 * for Hydrogen loaders and actions. It reads the API key from `context.env` (Oxygen has no
 * `process.env`), and it must never be imported into browser code.
 */

export interface ChargezenEnv {
  CHARGEZEN_KEY_ID?: string;
  CHARGEZEN_API_KEY?: string;
  CHARGEZEN_API_BASE_URL?: string;
}

/** Chargezen's error answer: {"error": {"code", "message", "failure"}}. */
export class ChargezenApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string | null,
    message: string,
    /** "permanent": retrying the same request won't help; "temporary": try again later. */
    readonly failure: 'permanent' | 'temporary' | null,
  ) {
    super(message);
    this.name = 'ChargezenApiError';
  }
}

export interface CustomerSearchResult {
  customers: Array<{
    customer_ref: { type: 'customer_modal'; id: string };
    name: string | null;
    email: string | null;
    phone: string | null;
  }>;
  has_more: boolean;
}

export interface SubscriptionListItem {
  subscription_ref: { type: string; id: string };
  status: 'active';
  items: Array<{
    line_id: string | null;
    product_title: string | null;
    variant_title: string | null;
    quantity: number | null;
    unit_price: string | null;
  }> | null;
  recurring_total: string | null;
  currency_code: string | null;
  next_charge_at: string | null;
  billing_interval: string | null;
  billing_interval_count: number | null;
  delivery_interval: string | null;
  delivery_interval_count: number | null;
}

export interface SubscriptionPage {
  active_subscriptions: SubscriptionListItem[];
  has_more: boolean;
  observed_at: string;
  next_cursor?: string | null;
}

export interface SwapReplacement {
  product_id: string;
  variant_id: string;
  title: string;
  variant_title: string;
  unit_price: string;
  currency: string;
  quantity: number;
  available_for_sale: boolean | null;
}

export interface SwapOptions {
  subscription: {
    subscription_ref: { type: 'customer_subscription_contract'; id: string };
    lines: Array<{
      line_id: string;
      product_title: string | null;
      variant_title: string | null;
      quantity: number | null;
      unit_price: string | null;
      replacements: SwapReplacement[];
    }>;
  };
}

/** One replacement for swap_product, copied from a swap_options replacement the customer reviewed. */
export interface ReviewedReplacement {
  line_id: string;
  variant_id: string;
  expected_unit_price: string;
  currency: string;
  expected_quantity: number;
}

export type Interval = 'day' | 'week' | 'month' | 'year';

export class ChargezenSubscriptionsClient {
  private readonly baseUrl: string;
  private readonly keyId: string;
  private readonly secret: string;

  constructor(env: ChargezenEnv) {
    const keyId = env.CHARGEZEN_KEY_ID?.trim();
    const secret = env.CHARGEZEN_API_KEY?.trim();
    if (!keyId || !secret) {
      throw new Error('Set CHARGEZEN_KEY_ID and CHARGEZEN_API_KEY in the storefront environment');
    }
    this.keyId = keyId;
    this.secret = secret;
    this.baseUrl = (env.CHARGEZEN_API_BASE_URL || 'https://api.chargezen.com/v1').replace(/\/$/, '');
  }

  private async request<T>(path: string, init: { method?: 'GET' | 'POST'; body?: unknown; idempotencyKey?: string } = {}): Promise<T> {
    const headers = new Headers({
      'X-Chargezen-Key-Id': this.keyId,
      Authorization: `Bearer ${this.secret}`,
      Accept: 'application/json',
    });
    if (init.body !== undefined) headers.set('Content-Type', 'application/json');
    if (init.idempotencyKey) headers.set('Idempotency-Key', init.idempotencyKey);

    const res = await fetch(`${this.baseUrl}${path}`, {
      method: init.method ?? 'GET',
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const data = (await res.json().catch(() => null)) as { error?: { code?: string; message?: string; failure?: string } } | null;
    if (!res.ok) {
      const error = data?.error;
      throw new ChargezenApiError(
        res.status,
        error?.code ?? null,
        error?.message ?? `Chargezen API answered HTTP ${res.status}`,
        error?.failure === 'permanent' || error?.failure === 'temporary' ? error.failure : null,
      );
    }
    return data as T;
  }

  private subscriptionPath(customerId: string, subscriptionId: string, action?: string) {
    const base = `/customers/${encodeURIComponent(customerId)}/subscriptions/${encodeURIComponent(subscriptionId)}`;
    return action ? `${base}/${action}` : base;
  }

  /** GET /customers?query= : up to 15 matches by email, phone, order number or name. */
  searchCustomers(query: string) {
    return this.request<CustomerSearchResult>(`/customers?query=${encodeURIComponent(query)}`);
  }

  /** GET /customers/{customer_id}/subscriptions : active native subscriptions, 5 a page. */
  listSubscriptions(customerId: string, after?: string) {
    const qs = after ? `?after=${encodeURIComponent(after)}` : '';
    return this.request<SubscriptionPage>(`/customers/${encodeURIComponent(customerId)}/subscriptions${qs}`);
  }

  getSubscription(customerId: string, subscriptionId: string) {
    return this.request<{ subscription: Record<string, unknown> }>(this.subscriptionPath(customerId, subscriptionId));
  }

  getUpcomingOrders(customerId: string, subscriptionId: string) {
    return this.request<Record<string, unknown>>(this.subscriptionPath(customerId, subscriptionId, 'upcoming_orders'));
  }

  /** The replacements swap_product takes, each with its reviewed price and quantity. */
  getSwapOptions(customerId: string, subscriptionId: string) {
    return this.request<SwapOptions>(this.subscriptionPath(customerId, subscriptionId, 'swap_options'));
  }

  pause(customerId: string, subscriptionId: string, idempotencyKey: string, resumeOn?: string) {
    return this.request(this.subscriptionPath(customerId, subscriptionId, 'pause'), {
      method: 'POST',
      idempotencyKey,
      body: resumeOn ? { resume_on: resumeOn } : {},
    });
  }

  resume(customerId: string, subscriptionId: string, idempotencyKey: string, nextBillingDate?: string) {
    return this.request(this.subscriptionPath(customerId, subscriptionId, 'resume'), {
      method: 'POST',
      idempotencyKey,
      body: nextBillingDate ? { next_billing_date: nextBillingDate } : {},
    });
  }

  /** Pass the subscription's current next_charge_at; it says which order to skip. */
  skipNext(customerId: string, subscriptionId: string, idempotencyKey: string, nextChargeAt: string) {
    return this.request(this.subscriptionPath(customerId, subscriptionId, 'skip_next'), {
      method: 'POST',
      idempotencyKey,
      body: { next_charge_at: nextChargeAt },
    });
  }

  updateFrequency(customerId: string, subscriptionId: string, idempotencyKey: string, interval: Interval, intervalCount: number) {
    return this.request(this.subscriptionPath(customerId, subscriptionId, 'update_frequency'), {
      method: 'POST',
      idempotencyKey,
      body: { interval, interval_count: intervalCount },
    });
  }

  /**
   * Swaps items for replacements listed by getSwapOptions. Send the price, currency and quantity the
   * customer saw: if they changed since, Chargezen refuses with 409 SUBSCRIPTION_SWAP_PRICE_CHANGED.
   */
  swapProduct(customerId: string, subscriptionId: string, idempotencyKey: string, replacements: ReviewedReplacement[]) {
    return this.request(this.subscriptionPath(customerId, subscriptionId, 'swap_product'), {
      method: 'POST',
      idempotencyKey,
      body: { replacements },
    });
  }
}

/**
 * The Chargezen customer for a signed-in shopper, found by the email on their Shopify customer
 * account (pass the email from `context.customerAccount`, never one the browser sent). Fails
 * closed: returns null when no customer has exactly this email, and throws when several do
 * rather than guess which one is theirs.
 */
export async function chargezenCustomerIdForEmail(
  client: ChargezenSubscriptionsClient,
  email: string | null | undefined,
): Promise<string | null> {
  const normalized = email?.trim().toLowerCase();
  if (!normalized) return null;

  const { customers } = await client.searchCustomers(normalized);
  const matches = customers.filter((customer) => customer.email?.trim().toLowerCase() === normalized);
  if (matches.length > 1) {
    throw new Response('More than one customer has this email. Contact the store.', { status: 409 });
  }
  return matches[0]?.customer_ref.id ?? null;
}
