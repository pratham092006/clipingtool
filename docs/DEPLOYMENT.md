# Vercel + Supabase + hosted video worker

**Optional legacy architecture.** The user's selected deployment is now Vercel-only browser processing. Follow [VERCEL-ONLY.md](VERCEL-ONLY.md) for the current setup; a worker is not required there.

## Current architecture

- **Vercel:** static React website, styles, browser transcription worker, and auth callback screen.
- **Supabase Auth:** Google OAuth, email/password sign-in, email confirmation, session refresh, password reset. Only a publishable key is used. No service-role key is needed.
- **Docker/Node worker:** API, Stripe webhooks, signed private-media access, SQLite account/project/usage records, FFmpeg, and persistent video storage.

The website sends authenticated requests and uploads **directly to the worker** using verified Supabase bearer tokens. It does not send large files through Vercel Functions. CORS allows exactly the website's configured origin. Video/thumbnail URLs are signed for one hour; reopen a project to renew them. Treat these temporary links as private.

Supabase's database and Storage are not used in this release. This avoids the free Storage plan's 50 MB individual-file ceiling. There is no SQL migration to run in your Supabase project. The worker still needs reliable persistent disk and backups.

## Vercel website

1. Import `pratham092006/clipingtool` into the selected Vercel workspace. The Git repository's root is the app root (do not enter the local parent directory name).
2. Keep the Vite preset. `vercel.json` sets `npm ci --ignore-scripts`, `npm run build`, and output `dist`. The website build does not install or run FFmpeg binaries.
3. Add these public build variables in Vercel:

| Setting | Value |
|---|---|
| `VITE_SUPABASE_URL` | Your Supabase HTTPS project URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The project's publishable key, or legacy anon key |
| `VITE_API_BASE_URL` | The hosted worker's HTTPS origin, with no path |

4. Redeploy after any variable change. Never put Stripe secrets, service-role keys, database passwords, or media-signing secrets in a `VITE_` variable.
5. Pick a stable website domain before configuring OAuth and the worker's CORS. Preview deployments can display the website but will not access a worker configured for a different origin.

Vercel Hobby is for personal, non-commercial use. The paid customer-facing service requires a suitable commercial Vercel plan. This repository does not buy or upgrade a plan automatically.

## Supabase sign-in

1. In **Authentication → URL Configuration**, set Site URL to the stable Vercel/custom domain. Add that origin's `/**` redirect pattern and `http://localhost:3000/**` for local testing. Use an exact deployment host rather than a wildcard matching every Vercel customer.
2. Keep email/password enabled and email confirmation on. Configure custom SMTP for public signups; validate sending limits and delivery with your selected provider. Built-in email delivery is intended for development.
3. In Google Cloud, configure an OAuth consent screen and a **Web application** OAuth client. Add the exact callback URL shown by Supabase's Google provider page as an authorized redirect URI (`https://YOUR_PROJECT.supabase.co/auth/v1/callback`).
4. Put Google's client ID and client secret into **Supabase → Authentication → Providers → Google**, then enable the provider. The client secret stays in that dashboard; the app does not need it. The sign-in screen checks whether Google is enabled before offering it.
5. Test Google sign-in, email confirmation, logout, and password reset on the deployed domain. PKCE links must open in the browser/device where the flow began. Enable production audiences/publishing in Google Cloud when appropriate.

The worker checks each managed access token with Supabase Auth and requires a confirmed email. Existing local accounts are never merged by matching email alone. Contact the developer for an explicit data migration if a local account already uses the same address.

## Hosted worker

Deploy the included `Dockerfile` to a Docker-capable host, such as an existing VPS or a host with persistent disks. One instance only. No host has been purchased or provisioned by this configuration.

Required worker variables:

| Setting | Value |
|---|---|
| `NODE_ENV` | `production` |
| `APP_URL` | Exact HTTPS website origin |
| `SUPABASE_URL` | Same Supabase project as the website |
| `SUPABASE_PUBLISHABLE_KEY` | Same public key as the website |
| `MEDIA_SIGNING_SECRET` | At least 32 random characters; generate locally, keep secret |
| `DATA_DIR` | `/app/data`, on a persistent mounted volume |
| `PORT` | Host-assigned port, or `3000` |

Start command without Docker: `npm run start:worker`. The Docker image sets the production command automatically. `/api/health` is the health-check endpoint. The root path identifies the worker rather than serving the website. Route HTTPS through your host's reverse proxy; configure upload size/time limits for 1 GB recordings. Use sufficient CPU/RAM and disk; measure with representative files before accepting payments. The image runs as the unprivileged `node` user, so its mounted data directory must be writable by UID 1000.

To generate the signing secret:

```sh
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

The worker can start with billing disconnected so sign-in/configuration can be tested, but production processing and paid downloads remain locked until an active subscription exists. Add `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, and `STRIPE_PRICE_ID` only on the worker. The price must be USD $20, recurring once a month. Point Stripe's signed webhook to the **worker** at `/api/billing/webhook`. Checkout and the customer portal return to `APP_URL`.

Do not scale to multiple replicas or use ephemeral disks with this version. SQLite and the in-process job lock require one persistent worker instance. A durable queue and shared metadata/object storage are future work.

## Verification and remaining work

- `npm test` validates clip/caption rules, key restrictions, signed media URLs, and managed identity using an isolated simulated Auth endpoint.
- `npm run test:smoke` checks a real captioned MP4 export, privacy between accounts, usage accounting, CORS, and signed thumbnails using temporary storage.
- `npm run build` creates the static website. A successful build does not verify live OAuth, password email delivery, Docker execution, billing, or worker hosting.
- Before public launch: complete external setup; email/account deletion; retention; backups/restore testing; security and resource-isolation review; quality and performance benchmarks; and customer policies/support.

If an elevated key was exposed, rotate/revoke it before launch. A public publishable key can remain in the browser by design. Do not replace it with a service-role key.

Official references: [Vercel setup guide](https://vercel.com/get-started.md), [Vercel function limits](https://vercel.com/docs/functions/limitations), [Vercel commercial-use rules](https://vercel.com/docs/plans/hobby), [Supabase Google sign-in](https://supabase.com/docs/guides/auth/social-login/auth-google), [Supabase storage limits](https://supabase.com/docs/guides/storage/uploads/file-limits), [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys).
