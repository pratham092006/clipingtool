import test from "node:test";
import assert from "node:assert/strict";
import { createCloudHandlers } from "../cloud/handlers.js";
const user = {
  id: "user-a",
  email: "creator@example.test",
  email_confirmed_at: "2026-01-01",
};
const request = (
  path = "me",
  method = "GET",
  token = "valid",
  origin = "https://studio.example",
) =>
  new Request(`https://studio.example/api/${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      Origin: origin,
    },
  });
const verifyUser = async (token) => (token === "valid" ? user : null);

test("Vercel account endpoint requires a verified identity and keeps unconfigured billing inactive", async () => {
  const handlers = createCloudHandlers({
    env: { APP_URL: "https://studio.example" },
    verifyUser,
  });
  assert.equal(
    (await handlers.account(request("me", "GET", null))).status,
    401,
  );
  const response = await handlers.account(request());
  const account = await response.json();
  assert.equal(account.id, user.id);
  assert.equal(account.active, false);
  assert.equal(account.minutesLimit, 30);
  assert.equal(account.processingMode, "browser");
  assert.equal(
    (await handlers.checkout(request("billing/checkout", "POST"))).status,
    503,
  );
  assert.equal(
    (
      await handlers.checkout(
        request("billing/checkout", "POST", "valid", "https://evil.example"),
      )
    ).status,
    403,
  );
});
test("matching email alone never gives another user a subscription", async () => {
  let subscriptionCalls = 0;
  const stripeClient = {
    customers: {
      list: async () => ({
        data: [
          {
            id: "attacker",
            email: user.email,
            metadata: { supabase_user_id: "other-user" },
          },
        ],
      }),
    },
    subscriptions: {
      list: async () => {
        subscriptionCalls++;
        return { data: [] };
      },
    },
  };
  const handlers = createCloudHandlers({
    env: { APP_URL: "https://studio.example", STRIPE_PRICE_ID: "price_20" },
    verifyUser,
    stripeClient,
  });
  assert.equal(
    (await (await handlers.account(request())).json()).active,
    false,
  );
  assert.equal(subscriptionCalls, 0);
  assert.equal(
    (await handlers.portal(request("billing/portal", "POST"))).status,
    400,
  );
});
test("checkout uses the configured $20 monthly price and rejects a mismatched price", async () => {
  let sessionInput;
  let amount = 2000;
  const stripeClient = {
    customers: {
      list: async () => ({
        data: [{ id: "customer-a", metadata: { supabase_user_id: user.id } }],
      }),
    },
    subscriptions: { list: async () => ({ data: [] }) },
    prices: {
      retrieve: async () => ({
        id: "price_20",
        currency: "usd",
        unit_amount: amount,
        recurring: { interval: "month", interval_count: 1 },
      }),
    },
    checkout: {
      sessions: {
        create: async (input) => {
          sessionInput = input;
          return { url: "https://checkout.stripe.test/session" };
        },
      },
    },
  };
  const handlers = createCloudHandlers({
    env: { APP_URL: "https://studio.example", STRIPE_PRICE_ID: "price_20" },
    verifyUser,
    stripeClient,
  });
  assert.equal(
    (await handlers.checkout(request("billing/checkout", "POST"))).status,
    200,
  );
  assert.equal(sessionInput.customer, "customer-a");
  assert.deepEqual(sessionInput.line_items, [
    { price: "price_20", quantity: 1 },
  ]);
  amount = 1000;
  assert.equal(
    (await handlers.checkout(request("billing/checkout", "POST"))).status,
    503,
  );
});
