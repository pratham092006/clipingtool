import express from "express";
import helmet from "helmet";
import { rateLimit } from "express-rate-limit";
import multer from "multer";
import Stripe from "stripe";
import {
  randomUUID,
  randomBytes,
  scryptSync,
  timingSafeEqual,
  createHash,
} from "node:crypto";
import { mkdir, rename, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  db,
  dataDir,
  period,
  usageFor,
  hasSubscription,
  projectJson,
} from "./store.js";
import { prepareMedia, renderMedia } from "./media.js";
import { suggestClips, validateSegments, toSrt } from "./clips.js";
import { createIdentityVerifier } from "./managed-auth.js";
import { createMediaSigner } from "./media-access.js";
import { createCloudinaryHandler } from "../cloud/cloudinary.js";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const production =
  process.env.NODE_ENV === "production" ||
  process.argv.includes("--production");
const port = Number(process.env.PORT || 3000);
const appUrl = process.env.APP_URL || `http://localhost:${port}`;
const stripe = process.env.STRIPE_SECRET_KEY
  ? new Stripe(process.env.STRIPE_SECRET_KEY)
  : null;
const verifyIdentity = createIdentityVerifier({
  url: process.env.SUPABASE_URL,
  key: process.env.SUPABASE_PUBLISHABLE_KEY,
  db,
});
if (
  production &&
  (!appUrl.startsWith("https://") ||
    !verifyIdentity ||
    !process.env.MEDIA_SIGNING_SECRET)
)
  throw new Error(
    "Production requires HTTPS APP_URL, Supabase settings, and MEDIA_SIGNING_SECRET. See .env.example.",
  );
const mediaSigner = createMediaSigner(
  process.env.MEDIA_SIGNING_SECRET || randomBytes(32).toString("hex"),
);
const workerOnly = process.argv.includes("--worker");
const app = express();
app.disable("x-powered-by");
app.use("/api", (req, res, next) => {
  const allowed = new URL(appUrl).origin;
  if (req.headers.origin === allowed) {
    res.setHeader("Access-Control-Allow-Origin", allowed);
    res.setHeader("Vary", "Origin");
    res.setHeader(
      "Access-Control-Allow-Headers",
      "Authorization, Content-Type",
    );
    res.setHeader(
      "Access-Control-Allow-Methods",
      "GET, POST, PUT, DELETE, OPTIONS",
    );
  }
  if (req.method === "OPTIONS")
    return res.sendStatus(req.headers.origin === allowed ? 204 : 403);
  next();
});
app.use(
  helmet({
    contentSecurityPolicy: false,
    crossOriginEmbedderPolicy: false,
    hsts: production ? undefined : false,
  }),
);
app.use(
  "/api",
  rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 500,
    standardHeaders: "draft-8",
    legacyHeaders: false,
  }),
);

async function syncSubscription(id) {
  const sub = await stripe.subscriptions.retrieve(id);
  const customer =
    typeof sub.customer === "string" ? sub.customer : sub.customer.id;
  const user = db
    .prepare("SELECT id FROM users WHERE stripe_customer=?")
    .get(customer);
  if (!user) return;
  const validPrice = sub.items.data.some(
    (item) => item.price.id === process.env.STRIPE_PRICE_ID,
  );
  const end = Math.max(
    0,
    ...sub.items.data.map(
      (item) => item.current_period_end || sub.current_period_end || 0,
    ),
  );
  db.prepare(
    "INSERT INTO subscriptions(id,user_id,status,period_end,updated) VALUES(?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET status=excluded.status,period_end=excluded.period_end,updated=excluded.updated",
  ).run(
    sub.id,
    user.id,
    validPrice ? sub.status : "invalid_price",
    end,
    Date.now(),
  );
}
// The raw body must precede the JSON parser for Stripe's signature verification.
app.post(
  "/api/billing/webhook",
  express.raw({ type: "application/json", limit: "1mb" }),
  async (req, res) => {
    if (!stripe || !process.env.STRIPE_WEBHOOK_SECRET)
      return res.status(503).json({ error: "Billing is not configured." });
    let event;
    try {
      event = stripe.webhooks.constructEvent(
        req.body,
        req.headers["stripe-signature"],
        process.env.STRIPE_WEBHOOK_SECRET,
      );
    } catch {
      return res.status(400).json({ error: "Invalid webhook signature." });
    }
    try {
      if (
        event.type === "checkout.session.completed" &&
        event.data.object.subscription
      )
        await syncSubscription(event.data.object.subscription);
      if (event.type.startsWith("customer.subscription."))
        await syncSubscription(event.data.object.id);
      res.json({ received: true });
    } catch {
      res
        .status(500)
        .json({ error: "Subscription sync failed. Stripe may retry." });
    }
  },
);
app.use(express.json({ limit: "4mb" }));
const cloudMedia = createCloudinaryHandler({
  env: { ...process.env, APP_URL: appUrl },
});
app.all("/api/media/cloudinary", async (req, res, next) => {
  try {
    const response = await cloudMedia(
      new Request(new URL(req.originalUrl, appUrl), {
        method: req.method,
        headers: req.headers,
        ...(req.method === "GET" || req.method === "HEAD"
          ? {}
          : { body: JSON.stringify(req.body) }),
      }),
    );
    response.headers.forEach((value, name) => res.setHeader(name, value));
    res.status(response.status).send(await response.text());
  } catch (error) {
    next(error);
  }
});
app.use("/api", (req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  if (
    !["GET", "HEAD", "OPTIONS"].includes(req.method) &&
    req.headers.origin !== new URL(appUrl).origin
  )
    return res
      .status(403)
      .json({ error: "Open the app on its configured address and try again." });
  next();
});
const authLimit = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: "draft-8",
  legacyHeaders: false,
});
const hashToken = (t) => createHash("sha256").update(t).digest("hex");
const passwordHash = (password, salt = randomBytes(16).toString("hex")) =>
  `${salt}:${scryptSync(password, salt, 64).toString("hex")}`;
async function session(req, res, next) {
  if (verifyIdentity) {
    try {
      const user = await verifyIdentity(req.headers.authorization);
      if (!user)
        return res.status(401).json({ error: "Please sign in to continue." });
      req.user = user;
      return next();
    } catch (e) {
      return res.status(409).json({
        error: e.message.startsWith("An existing local account")
          ? e.message
          : "Your identity could not be verified. Please try signing in again.",
      });
    }
  }
  const token = (req.headers.cookie || "")
    .split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("clipforge_session="))
    ?.slice(18);
  const row = token
    ? db
        .prepare(
          "SELECT users.* FROM sessions JOIN users ON users.id=sessions.user_id WHERE sessions.token=? AND sessions.expires>?",
        )
        .get(hashToken(token), Date.now())
    : null;
  if (!row)
    return res.status(401).json({ error: "Please sign in to continue." });
  req.user = row;
  next();
}
function setSession(res, userId) {
  const token = randomBytes(32).toString("hex");
  db.prepare("DELETE FROM sessions WHERE expires<?").run(Date.now());
  db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
    hashToken(token),
    userId,
    Date.now() + 7 * 86400000,
  );
  res.cookie("clipforge_session", token, {
    httpOnly: true,
    sameSite: "strict",
    secure: production,
    maxAge: 7 * 86400000,
    path: "/",
  });
}
function account(user) {
  return {
    id: user.id,
    email: user.email,
    development: !production,
    active: !production || hasSubscription(user.id),
    minutesUsed: usageFor(user.id),
    minutesLimit: 150,
    billingConfigured: !!stripe && !!process.env.STRIPE_PRICE_ID,
    authProvider: verifyIdentity ? "supabase" : "local",
  };
}
function serializeProject(p) {
  const result = projectJson(p);
  result.assets = {};
  for (const asset of ["video", "audio", "thumbnail"])
    result.assets[asset] = mediaSigner.sign(`/api/media/${p.id}/${asset}`);
  return result;
}
function entitled(req, res, next) {
  if (production && !hasSubscription(req.user.id))
    return res.status(402).json({
      error: "An active Creator subscription is required.",
      code: "subscription_required",
    });
  next();
}
function ownProject(req, res, next) {
  const p = db
    .prepare("SELECT * FROM projects WHERE id=? AND user_id=?")
    .get(req.params.id, req.user.id);
  if (!p) return res.status(404).json({ error: "Project not found." });
  req.project = p;
  req.projectDir = path.join(dataDir, p.id);
  next();
}
app.get("/api/health", (_, res) =>
  res.json({
    ok: true,
    mode: production ? "production" : "development",
    auth: verifyIdentity ? "supabase" : "local",
    billing: !!stripe && !!process.env.STRIPE_PRICE_ID,
  }),
);
app.use("/api/auth", (req, res, next) => {
  if (verifyIdentity)
    return res
      .status(409)
      .json({ error: "Use the Supabase sign-in form on this website." });
  next();
});
app.post("/api/auth/register", authLimit, (req, res) => {
  const email = String(req.body.email || "")
      .trim()
      .toLowerCase(),
    password = String(req.body.password || "");
  if (
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ||
    email.length > 254 ||
    password.length < 12 ||
    password.length > 128
  )
    return res.status(400).json({
      error: "Enter a valid email and a password with 12–128 characters.",
    });
  try {
    const id = randomUUID();
    db.prepare(
      "INSERT INTO users(id,email,password,created) VALUES(?,?,?,?)",
    ).run(id, email, passwordHash(password), Date.now());
    setSession(res, id);
    res.json(account(db.prepare("SELECT * FROM users WHERE id=?").get(id)));
  } catch {
    res
      .status(409)
      .json({ error: "Could not create this account. Try signing in." });
  }
});
app.post("/api/auth/login", authLimit, (req, res) => {
  const email = String(req.body.email || "")
      .trim()
      .toLowerCase(),
    password = String(req.body.password || "");
  if (password.length > 128)
    return res.status(400).json({ error: "Invalid credentials." });
  const user = db.prepare("SELECT * FROM users WHERE email=?").get(email);
  const stored =
    (!user?.supabase_id && user?.password) ||
    passwordHash("dummy-password", "00000000000000000000000000000000");
  const candidate = passwordHash(password, stored.split(":")[0]);
  if (
    !user ||
    user.supabase_id ||
    !timingSafeEqual(Buffer.from(candidate), Buffer.from(stored))
  )
    return res.status(401).json({ error: "Email or password is incorrect." });
  setSession(res, user.id);
  res.json(account(user));
});
app.post("/api/auth/logout", session, (req, res) => {
  const token = (req.headers.cookie || "")
    .split(";")
    .map((x) => x.trim())
    .find((x) => x.startsWith("clipforge_session="))
    ?.slice(18);
  if (token)
    db.prepare("DELETE FROM sessions WHERE token=?").run(hashToken(token));
  res.clearCookie("clipforge_session", { path: "/" });
  res.json({ ok: true });
});
app.get("/api/me", session, (req, res) => res.json(account(req.user)));
app.post("/api/billing/checkout", session, async (req, res) => {
  if (!stripe || !process.env.STRIPE_PRICE_ID)
    return res.status(503).json({
      error:
        "Payments are not connected yet. Local development is free; no payment has been taken.",
    });
  if (hasSubscription(req.user.id))
    return res.status(409).json({
      error: "You already have an active plan. Use Manage subscription.",
    });
  const price = await stripe.prices.retrieve(process.env.STRIPE_PRICE_ID);
  if (
    price.currency !== "usd" ||
    price.unit_amount !== 2000 ||
    price.recurring?.interval !== "month" ||
    price.recurring?.interval_count !== 1
  )
    return res.status(503).json({
      error: "The configured plan must be exactly USD $20 per month.",
    });
  let customer = req.user.stripe_customer;
  if (!customer) {
    const c = await stripe.customers.create(
      { email: req.user.email, metadata: { userId: req.user.id } },
      { idempotencyKey: `customer-${req.user.id}` },
    );
    customer = c.id;
    db.prepare("UPDATE users SET stripe_customer=? WHERE id=?").run(
      customer,
      req.user.id,
    );
  }
  const checkout = await stripe.checkout.sessions.create({
    customer,
    mode: "subscription",
    line_items: [{ price: price.id, quantity: 1 }],
    success_url: `${appUrl}/?billing=success`,
    cancel_url: `${appUrl}/?billing=cancelled`,
    client_reference_id: req.user.id,
  });
  res.json({ url: checkout.url });
});
app.post("/api/billing/portal", session, async (req, res) => {
  if (!stripe || !req.user.stripe_customer)
    return res.status(400).json({ error: "No billing account is connected." });
  const portal = await stripe.billingPortal.sessions.create({
    customer: req.user.stripe_customer,
    return_url: appUrl,
  });
  res.json({ url: portal.url });
});
app.get("/api/projects", session, (req, res) =>
  res.json(
    db
      .prepare("SELECT * FROM projects WHERE user_id=? ORDER BY created DESC")
      .all(req.user.id)
      .map(serializeProject),
  ),
);
const temp = path.join(dataDir, "uploads");
await mkdir(temp, { recursive: true });
const upload = multer({
  dest: temp,
  limits: { fileSize: 1024 * 1024 * 1024, files: 1 },
  fileFilter: (_, file, cb) =>
    cb(null, /\.(mp4|mov)$/i.test(file.originalname)),
});
let processing = false;
app.post(
  "/api/projects",
  session,
  entitled,
  rateLimit({ windowMs: 60 * 60 * 1000, limit: 20 }),
  upload.single("video"),
  async (req, res) => {
    if (!req.file)
      return res
        .status(400)
        .json({ error: "Choose an MP4 or MOV video, up to 1 GB." });
    if (processing) {
      await rm(req.file.path, { force: true });
      return res
        .status(429)
        .json({ error: "The video worker is busy. Try again shortly." });
    }
    processing = true;
    const id = randomUUID(),
      dir = path.join(dataDir, id);
    try {
      if (req.body.rights !== "true")
        throw new Error("Confirm you have permission to process this video.");
      const diskUsage = db
        .prepare(
          "SELECT COALESCE(SUM(duration),0) AS seconds FROM projects WHERE user_id=?",
        )
        .get(req.user.id).seconds;
      if (diskUsage >= 3 * 3600)
        throw new Error(
          "Your library holds 3 hours of video. Delete an older project first.",
        );
      await mkdir(dir, { recursive: true });
      await rename(req.file.path, path.join(dir, "source"));
      const meta = await prepareMedia(dir);
      if (diskUsage + meta.duration > 3 * 3600)
        throw new Error(
          "This video would exceed your 3-hour library limit. Delete an older project first.",
        );
      if (usageFor(req.user.id) + meta.duration / 60 > 150)
        throw new Error(
          "This video exceeds your remaining monthly processing minutes.",
        );
      const name = String(req.file.originalname)
        .slice(0, 180)
        .replace(/\.[^.]+$/, "");
      db.prepare(
        "INSERT INTO projects(id,user_id,name,duration,width,height,status,created) VALUES(?,?,?,?,?,?,?,?)",
      ).run(
        id,
        req.user.id,
        name,
        meta.duration,
        meta.width,
        meta.height,
        "uploaded",
        Date.now(),
      );
      res
        .status(201)
        .json(
          serializeProject(
            db.prepare("SELECT * FROM projects WHERE id=?").get(id),
          ),
        );
    } catch (e) {
      await rm(dir, { recursive: true, force: true });
      await rm(req.file.path, { force: true });
      res.status(400).json({
        error: e.message.startsWith("FFmpeg")
          ? "This video could not be decoded. Try a standard MP4 with an audio track."
          : e.message,
      });
    } finally {
      processing = false;
    }
  },
);
app.get("/api/projects/:id/:asset", session, ownProject, (req, res, next) => {
  const files = {
    video: "source",
    audio: "audio.wav",
    thumbnail: "thumbnail.jpg",
  };
  if (!files[req.params.asset]) return next();
  res.type(
    req.params.asset === "video"
      ? "video/mp4"
      : req.params.asset === "audio"
        ? "audio/wav"
        : "image/jpeg",
  );
  res.sendFile(path.join(req.projectDir, files[req.params.asset]));
});
app.get("/api/media/:id/:asset", (req, res) => {
  if (!mediaSigner.verify(req.path, req.query.expires, req.query.signature))
    return res.status(403).json({
      error: "This media link expired. Reopen the project to refresh it.",
    });
  if (!db.prepare("SELECT id FROM projects WHERE id=?").get(req.params.id))
    return res.status(404).json({ error: "Project not found." });
  const files = {
    video: "source",
    audio: "audio.wav",
    thumbnail: "thumbnail.jpg",
  };
  const file = files[req.params.asset];
  if (!file) return res.status(404).json({ error: "Media not found." });
  res.type(
    req.params.asset === "video"
      ? "video/mp4"
      : req.params.asset === "audio"
        ? "audio/wav"
        : "image/jpeg",
  );
  res.sendFile(path.join(dataDir, req.params.id, file));
});
app.put(
  "/api/projects/:id/transcript",
  session,
  entitled,
  ownProject,
  (req, res) => {
    try {
      if (
        req.body.target !== undefined &&
        ![25, 45, 75].includes(req.body.target)
      )
        return res
          .status(400)
          .json({ error: "Choose one of the supported clip lengths." });
      const segments = validateSegments(
        req.body.segments,
        req.project.duration,
      );
      if (
        !db
          .prepare("SELECT project_id FROM usage WHERE project_id=?")
          .get(req.project.id)
      ) {
        if (usageFor(req.user.id) + req.project.duration / 60 > 150)
          return res
            .status(402)
            .json({ error: "Not enough monthly processing minutes." });
        db.prepare("INSERT INTO usage VALUES(?,?,?,?)").run(
          req.project.id,
          req.user.id,
          period(),
          req.project.duration / 60,
        );
      }
      const clips = suggestClips(
        segments,
        req.project.duration,
        Number(req.body.target) || 45,
        10,
      );
      db.prepare(
        "UPDATE projects SET transcript=?,clips=?,status=?,charged_period=? WHERE id=?",
      ).run(
        JSON.stringify(segments),
        JSON.stringify(clips),
        "ready",
        period(),
        req.project.id,
      );
      res.json(
        serializeProject(
          db.prepare("SELECT * FROM projects WHERE id=?").get(req.project.id),
        ),
      );
    } catch (e) {
      res.status(400).json({ error: e.message });
    }
  },
);
app.delete("/api/projects/:id", session, ownProject, async (req, res) => {
  if (processing)
    return res.status(409).json({
      error:
        "Wait for the current video job to finish before deleting a project.",
    });
  await rm(req.projectDir, { recursive: true, force: true });
  db.prepare("DELETE FROM projects WHERE id=?").run(req.project.id);
  res.json({ ok: true });
});
app.post(
  "/api/projects/:id/exports",
  session,
  entitled,
  ownProject,
  rateLimit({ windowMs: 15 * 60 * 1000, limit: 20 }),
  async (req, res) => {
    if (processing)
      return res
        .status(429)
        .json({ error: "The video worker is busy. Try again shortly." });
    const { start, end, style, format, focus, captions } = req.body;
    if (
      !Number.isFinite(start) ||
      !Number.isFinite(end) ||
      start < 0 ||
      end > req.project.duration ||
      end <= start ||
      end - start > 180 ||
      !["clean", "bold", "wordpop", "highlight"].includes(style) ||
      !["vertical", "square", "landscape"].includes(format) ||
      !Number.isFinite(focus) ||
      focus < 0 ||
      focus > 100 ||
      typeof captions !== "boolean"
    )
      return res.status(400).json({
        error:
          "Choose a valid clip up to 180 seconds, caption style, and format.",
      });
    if (req.project.status !== "ready")
      return res
        .status(409)
        .json({ error: "Generate or import captions before exporting." });
    const existing = db
      .prepare("SELECT COUNT(*) AS n FROM exports WHERE project_id=?")
      .get(req.project.id).n;
    if (existing >= 20)
      return res.status(400).json({
        error:
          "This project has reached its 20-export storage limit. Download your clips and delete the project to free storage.",
      });
    const id = randomUUID();
    processing = true;
    db.prepare(
      "INSERT INTO exports(id,project_id,status,created) VALUES(?,?,?,?)",
    ).run(id, req.project.id, "rendering", Date.now());
    res.status(202).json({ id, status: "rendering" });
    try {
      await renderMedia(req.projectDir, id, projectJson(req.project), req.body);
      db.prepare("UPDATE exports SET status=? WHERE id=?").run("ready", id);
    } catch {
      db.prepare("UPDATE exports SET status=?,error=? WHERE id=?").run(
        "failed",
        "Export failed. Try again or choose a shorter clip.",
        id,
      );
    } finally {
      processing = false;
    }
  },
);
app.get(
  "/api/projects/:id/exports/:exportId",
  session,
  ownProject,
  (req, res) => {
    const row = db
      .prepare(
        "SELECT id,status,error FROM exports WHERE id=? AND project_id=?",
      )
      .get(req.params.exportId, req.project.id);
    if (!row) return res.status(404).json({ error: "Export not found." });
    res.json(row);
  },
);
app.get(
  "/api/projects/:id/exports/:exportId/download",
  session,
  entitled,
  ownProject,
  (req, res) => {
    const row = db
      .prepare(
        "SELECT id FROM exports WHERE id=? AND project_id=? AND status='ready'",
      )
      .get(req.params.exportId, req.project.id);
    if (!row) return res.status(404).json({ error: "Export is not ready." });
    res.download(
      path.join(req.projectDir, `${row.id}.mp4`),
      "clipforge-clip.mp4",
    );
  },
);
app.get("/api/projects/:id/subtitles", session, ownProject, (req, res) => {
  const start = Number(req.query.start || 0),
    end = Number(req.query.end || req.project.duration);
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start
  )
    return res.status(400).json({ error: "Invalid subtitle range." });
  res
    .type("text/plain")
    .attachment("captions.srt")
    .send(toSrt(projectJson(req.project).transcript, start, end));
});
app.use("/api", (_, res) =>
  res.status(404).json({ error: "This action is not available." }),
);
if (workerOnly) {
  app.get("/", (_, res) =>
    res.json({ service: "clipforge-worker", website: appUrl }),
  );
} else if (production) {
  app.use(express.static(path.join(root, "dist")));
  app.get("/{*path}", (_, res) =>
    res.sendFile(path.join(root, "dist", "index.html")),
  );
} else {
  const { createServer } = await import("vite");
  const vite = await createServer({
    root,
    server: { middlewareMode: true },
    appType: "spa",
  });
  app.use(vite.middlewares);
}
app.use((err, req, res, next) => {
  console.error(err.message);
  res.status(err.code === "LIMIT_FILE_SIZE" ? 413 : 500).json({
    error:
      err.code === "LIMIT_FILE_SIZE"
        ? "The maximum upload is 1 GB."
        : "Something went wrong. Please try again.",
  });
});
// Restart recovery: interrupted renders remain visible as failed rather than hanging forever.
db.prepare(
  "UPDATE exports SET status='failed',error='The server restarted. Please export again.' WHERE status='rendering'",
).run();
app.listen(port, production ? "0.0.0.0" : "127.0.0.1", () =>
  console.log(
    `ClipForge: ${appUrl} (${production ? "paid production" : "free local development"})`,
  ),
);
