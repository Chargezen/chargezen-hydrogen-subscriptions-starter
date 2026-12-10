/**
 * Server-side Chargezen Subscriptions REST client for Shopify Hydrogen / Remix loaders & actions.
 * Calls /api/v1/external/customers/:customer_id/subscriptions/* using ShopApiKey (never exposed to browser).
 */

export interface ChargezenEnv {
  CHARGEZEN_API_KEY: string;
  CHARGEZEN_API_BASE_URL?: string;
}

export class ChargezenSubscriptionsClient {
  private readonly baseUrl: string;
  private readonly apiKey: string;

  constructor(env: ChargezenEnv) {
    if (!env.CHARGEZEN_API_KEY?.trim()) {
      throw new Error('CHARGEZEN_API_KEY is required on the server');
    }
    this.apiKey = env.CHARGEZEN_API_KEY.trim();
    this.baseUrl = (env.CHARGEZEN_API_BASE_URL || 'https://api.chargezen.com').replace(/\/$/, '');
  }

  private async request<T>(path: string, init: RequestInit & { idempotencyKey?: string } = {}): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set('Authorization', `Bearer ${this.apiKey}`);
    headers.set('Content-Type', 'application/json');
    if (init.idempotencyKey) {
      headers.set('Idempotency-Key', init.idempotencyKey);
    }

    const res = await fetch(`${this.baseUrl}${path}`, { ...init, headers });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`Chargezen Subscriptions API (${res.status}): ${JSON.stringify(data)}`);
    }
    return data as T;
  }

  listSubscriptions(customerUuid: string, after?: string) {
    const qs = after ? `?after=${encodeURIComponent(after)}` : '';
    return this.request(`/api/v1/external/customers/${encodeURIComponent(customerUuid)}/subscriptions${qs}`);
  }

  getSubscription(customerUuid: string, subscriptionId: string) {
    return this.request(
      `/api/v1/external/customers/${encodeURIComponent(customerUuid)}/subscriptions/${encodeURIComponent(subscriptionId)}`,
    );
  }

  getUpcomingOrders(customerUuid: string, subscriptionId: string) {
    return this.request(
      `/api/v1/external/customers/${encodeURIComponent(customerUuid)}/subscriptions/${encodeURIComponent(subscriptionId)}/upcoming_orders`,
    );
  }

  getSwapOptions(customerUuid: string, subscriptionId: string) {
    return this.request(
      `/api/v1/external/customers/${encodeURIComponent(customerUuid)}/subscriptions/${encodeURIComponent(subscriptionId)}/swap_options`,
    );
  }

  pause(customerUuid: string, subscriptionId: string, idempotencyKey: string, resumeOn?: string) {
    return this.request(
      `/api/v1/external/customers/${encodeURIComponent(customerUuid)}/subscriptions/${encodeURIComponent(subscriptionId)}/pause`,
      {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify(resumeOn ? { resume_on: resumeOn } : {}),
      },
    );
  }

  resume(customerUuid: string, subscriptionId: string, idempotencyKey: string, nextBillingDate?: string) {
    return this.request(
      `/api/v1/external/customers/${encodeURIComponent(customerUuid)}/subscriptions/${encodeURIComponent(subscriptionId)}/resume`,
      {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify(nextBillingDate ? { next_billing_date: nextBillingDate } : {}),
      },
    );
  }

  skipNext(customerUuid: string, subscriptionId: string, idempotencyKey: string, nextChargeAt: string) {
    return this.request(
      `/api/v1/external/customers/${encodeURIComponent(customerUuid)}/subscriptions/${encodeURIComponent(subscriptionId)}/skip_next`,
      {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify({ next_charge_at: nextChargeAt }),
      },
    );
  }

  updateFrequency(
    customerUuid: string,
    subscriptionId: string,
    idempotencyKey: string,
    interval: 'day' | 'week' | 'month' | 'year',
    intervalCount: number,
  ) {
    return this.request(
      `/api/v1/external/customers/${encodeURIComponent(customerUuid)}/subscriptions/${encodeURIComponent(subscriptionId)}/update_frequency`,
      {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify({ interval, interval_count: intervalCount }),
      },
    );
  }
}
