import Stripe from "stripe";
import { createClient } from "@supabase/supabase-js";
import { assertPublicKey } from "../shared/public-key.js";

export function createCloudHandlers({
  env = process.env,
  verifyUser,
  stripeClient,
} = {}) {
  const json = (data, status = 200) =>
    Response.json(data, {
      status,
      headers: {
        "Cache-Control": "no-store",
        "Referrer-Policy": "no-referrer",
      },
    });
  let authClient;
  async function userFor(request) {
    const token = request.headers.get("authorization");
    if (!token?.startsWith("Bearer ")) return null;
    if (verifyUser) return verifyUser(token.slice(7));
    const url = env.SUPABASE_URL || env.VITE_SUPABASE_URL,
      key = env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY;
    if (!url || !key) return null;
    assertPublicKey(key);
    authClient ??= createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const { data, error } = await authClient.auth.getUser(token.slice(7));
    return !error && data.user?.email_confirmed_at ? data.user : null;
  }
  const stripe =
    stripeClient ||
    (env.STRIPE_SECRET_KEY ? new Stripe(env.STRIPE_SECRET_KEY) : null);
  async function customerFor(user, create = false) {
    const listed = await stripe.customers.list({
      email: user.email,
      limit: 100,
    });
    const existing = listed.data.find(
      (c) => c.metadata?.supabase_user_id === user.id && !c.deleted,
    );
    if (existing) return existing;
    if (!create) return null;
    return stripe.customers.create(
      { email: user.email, metadata: { supabase_user_id: user.id } },
      { idempotencyKey: `clipforge-customer-${user.id}` },
    );
  }
  async function subscriptionFor(customer) {
    if (!customer) return null;
    const subs = await stripe.subscriptions.list({
      customer: customer.id,
      status: "all",
      limit: 100,
    });
    return subs.data.find(
      (s) =>
        ["active", "trialing"].includes(s.status) &&
        s.items.data.some(
          (i) =>
            i.price.id === env.STRIPE_PRICE_ID &&
            i.price.currency === "usd" &&
            i.price.unit_amount === 2000 &&
            i.price.recurring?.interval === "month" &&
            i.price.recurring?.interval_count === 1,
        ),
    );
  }
  async function handle(request, action) {
    try {
      const method = action === "account" ? "GET" : "POST";
      if (request.method !== method)
        return json({ error: "Method not allowed." }, 405);
      if (method === "POST") {
        if (
          !env.APP_URL ||
          request.headers.get("origin") !== new URL(env.APP_URL).origin
        )
          return json(
            { error: "Use the configured website address to open billing." },
            403,
          );
      }
      const user = await userFor(request);
      if (!user?.id || !user.email)
        return json({ error: "Please sign in with a confirmed email." }, 401);
      const configured = !!stripe && !!env.STRIPE_PRICE_ID;
      const customer = configured ? await customerFor(user) : null;
      const subscription = configured ? await subscriptionFor(customer) : null;
      if (action === "account")
        return json({
          id: user.id,
          email: user.email,
          active: !!subscription,
          canProcess: true,
          plan: subscription ? "creator" : "browser-trial",
          development: false,
          minutesUsed: 0,
          minutesLimit: subscription ? 150 : 30,
          billingConfigured: configured,
          authProvider: "supabase",
          processingMode: "browser",
        });
      if (!configured)
        return json(
          {
            error:
              "Payments are not connected yet. You can try browser processing; no payment has been taken.",
          },
          503,
        );
      if (action === "portal") {
        if (!customer)
          return json({ error: "No billing account is connected yet." }, 400);
        const session = await stripe.billingPortal.sessions.create({
          customer: customer.id,
          return_url: env.APP_URL,
        });
        return json({ url: session.url });
      }
      if (subscription)
        return json(
          {
            error:
              "Your Creator plan is already active. Use Manage subscription.",
          },
          409,
        );
      const price = await stripe.prices.retrieve(env.STRIPE_PRICE_ID);
      if (
        price.currency !== "usd" ||
        price.unit_amount !== 2000 ||
        price.recurring?.interval !== "month" ||
        price.recurring?.interval_count !== 1
      )
        return json(
          { error: "The plan must be exactly USD $20 per month." },
          503,
        );
      const checkout = await stripe.checkout.sessions.create(
        {
          customer: (customer || (await customerFor(user, true))).id,
          mode: "subscription",
          line_items: [{ price: price.id, quantity: 1 }],
          client_reference_id: user.id,
          success_url: `${env.APP_URL}/?billing=success`,
          cancel_url: `${env.APP_URL}/?billing=cancelled`,
        },
        {
          idempotencyKey: `clipforge-checkout-${user.id}-${Math.floor(Date.now() / 60000)}`,
        },
      );
      return json({ url: checkout.url });
    } catch {
      return json(
        {
          error:
            "The account or billing service is temporarily unavailable. Please try again.",
        },
        503,
      );
    }
  }
  return {
    account: (request) => handle(request, "account"),
    checkout: (request) => handle(request, "checkout"),
    portal: (request) => handle(request, "portal"),
  };
}
export const handlers = createCloudHandlers();
