import test from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import { createIdentityVerifier } from "../server/managed-auth.js";
import { createMediaSigner } from "../server/media-access.js";
import { assertPublicKey } from "../shared/public-key.js";

test("configuration refuses secret keys in public settings", () => {
  assert.doesNotThrow(() => assertPublicKey("sb_publishable_test"));
  assert.throws(() => assertPublicKey("sb_secret_do-not-use"));
  const jwt = (role) =>
    "e30." +
    Buffer.from(JSON.stringify({ role })).toString("base64url") +
    ".signature";
  assert.doesNotThrow(() => assertPublicKey(jwt("anon")));
  assert.throws(() => assertPublicKey(jwt("service_role")));
});
test("media access links bind path and expiry and resist tampering", () => {
  const signer = createMediaSigner(
    "a-strong-test-secret-with-at-least-32-characters",
  );
  const now = 1800000000000,
    path = "/api/media/project/video";
  const url = new URL(signer.sign(path, now), "https://worker.example");
  const expiry = url.searchParams.get("expires"),
    signature = url.searchParams.get("signature");
  assert.equal(signer.verify(path, expiry, signature, now), true);
  assert.equal(
    signer.verify(path.replace("project", "other"), expiry, signature, now),
    false,
  );
  assert.equal(signer.verify(path, expiry, signature, now + 3601000), false);
  assert.equal(signer.verify(path, expiry, "x".repeat(64), now), false);
  assert.equal(signer.verify(path, Number(expiry) + 1, signature, now), false);
});
test("managed identity validates remotely, rejects unconfirmed users and avoids email linking", async () => {
  const db = new DatabaseSync(":memory:");
  db.exec(
    "CREATE TABLE users(id TEXT PRIMARY KEY,email TEXT UNIQUE,password TEXT,created INTEGER,supabase_id TEXT UNIQUE)",
  );
  const user = {
    id: "9eb0d97d-a0e4-49c6-9885-ac8fdc0ad5a0",
    email: "verified@example.test",
    email_confirmed_at: new Date().toISOString(),
    app_metadata: {},
    user_metadata: {},
    aud: "authenticated",
    created_at: new Date().toISOString(),
  };
  let lookups = 0;
  const server = createServer((req, res) => {
    lookups++;
    res.setHeader("Content-Type", "application/json");
    if (req.headers.authorization === "Bearer valid")
      res.end(JSON.stringify(user));
    else if (req.headers.authorization === "Bearer unconfirmed")
      res.end(JSON.stringify({ ...user, email_confirmed_at: null }));
    else {
      res.writeHead(401);
      res.end(JSON.stringify({ msg: "Invalid token", code: "bad_jwt" }));
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  try {
    const verify = createIdentityVerifier({
      url: `http://127.0.0.1:${server.address().port}`,
      key: "sb_publishable_test",
      db,
    });
    assert.equal(await verify(undefined), null);
    assert.equal(lookups, 0);
    assert.equal(await verify("Bearer forged"), null);
    assert.equal(await verify("Bearer unconfirmed"), null);
    const account = await verify("Bearer valid");
    assert.equal(account.supabase_id, user.id);
    assert.equal((await verify("Bearer valid")).id, account.id);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM users").get().n, 1);
    db.exec("DELETE FROM users");
    db.prepare("INSERT INTO users VALUES(?,?,?,?,?)").run(
      "local",
      user.email,
      "hash",
      Date.now(),
      null,
    );
    await assert.rejects(
      () => verify("Bearer valid"),
      /automatic account linking is disabled/,
    );
  } finally {
    server.closeAllConnections();
    await new Promise((r) => server.close(r));
    db.close();
  }
});
