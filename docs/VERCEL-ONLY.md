# Vercel-only ClipForge

This is the current deployment design. No VPS, Railway, Render, persistent Node server, or Docker worker is required for the deployed app.

## Where things run

- Vercel serves the website, the FFmpeg WebAssembly runtime, and small account/billing functions.
- Supabase handles email/password, email confirmation, password reset, and Google sign-in after its provider is configured.
- The visitor's browser decodes audio, transcribes speech, suggests clips, renders captions into MP4s, and stores recordings/exports in IndexedDB. Video files are not uploaded to Vercel or Supabase.
- Optional Cloudinary storage backs up originals and finished clips directly from the browser using authenticated delivery. The server signs uploads and temporary downloads after verifying Supabase identity. See the README's Cloudinary setup section. Editing metadata remains browser-local.
- Stripe, when connected, is the subscription source of truth. The account function verifies the Supabase access token and reads subscriptions from Stripe; a checkout redirect does not grant paid access.

## Initial limits

Use a recent desktop Chrome or Edge browser. Recordings must be MP4/MOV files the browser can decode, with a maximum of **100 MB and 15 minutes**. Exports can be **up to 90 seconds**, in vertical 1080 × 1920, square 1080 × 1080, or landscape 1920 × 1080. Keep the tab open during transcription and export. Mobile and low-memory computers may fail on large recordings; start with a short file.

Direct HTTPS MP4/MOV links can be imported in the browser when the video host permits cross-origin downloads. YouTube and Kick page links are not supported. Only use videos you have permission to use.

The editor's optional Auto-track face button uses Google's MediaPipe face detector in the browser and follows the largest detected face with a moving horizontal crop. It downloads the detector runtime and model on first use. Review the result: small, obscured, multiple, rapidly moving, or off-screen faces may be missed or the wrong face may be followed. Change the timing or format and run tracking again; moving the manual slider turns tracking off. Frame analysis and video processing remain on the device.

This version allows 10 projects per browser/account and 10 saved exports per project. Download important recordings and clips. Editing sessions do not sync across devices, and clearing browser data removes local files. Connected Cloudinary backups can be downloaded separately from My projects. Private/incognito browsing may not retain local files after closing.

The alpha offers 30 trial source minutes per UTC calendar month in a browser. An active USD $20/month Creator subscription displays 150 minutes. **These usage counters and processing controls are browser-side, can be reset or modified, and are not a secure server-enforced paywall or billing ledger.** A persistent, server-authorized usage ledger is required before selling a strictly metered service. Browser-side processing code cannot provide a strong paywall by itself. Do not describe the alpha as having server-enforced credits.

## Vercel settings

The repository root is the project root. Use the checked-in `vercel.json`: Vite, build `npm run build`, output `dist`, install `npm ci --ignore-scripts`. The deployed API functions do not import FFmpeg or SQLite. Native packages remain only for the optional legacy local-server workflow/tests.

Public build variables:

| Name | Value |
|---|---|
| `VITE_PROCESSING_MODE` | `browser` |
| `VITE_SUPABASE_URL` | Your Supabase HTTPS URL |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Your publishable or anon key |
| `VITE_API_BASE_URL` | Leave empty for same-origin Vercel API functions |

Server-only settings:

| Name | Value |
|---|---|
| `APP_URL` | `https://clipingtool.vercel.app` or your chosen stable domain |
| `STRIPE_SECRET_KEY` | Stripe test key first; never use a `VITE_` prefix |
| `STRIPE_PRICE_ID` | A USD $20 recurring price billed every month |

The account functions use the same public Supabase settings already supplied for the website. No Supabase service-role key, database password, cloud bucket, or SQL migration is needed. Never put elevated credentials in public variables.

Without Stripe settings, paid subscriptions remain inactive and checkout returns an explanatory error. Browser trials can still be used. This stateless design reads current Stripe subscriptions directly, so it does not depend on a subscription webhook writing a local database. Test checkout, renewal, failed payment, cancellation, and the customer portal with your own Stripe test account before live billing.

Customer lookup checks both the authenticated email and server-assigned `supabase_user_id` metadata. Matching email alone does not link a billing account. Changing an account's email needs an explicit billing migration until an account-update workflow exists.

## Google sign-in

1. Create a Web OAuth client in Google Cloud after setting up its consent screen. Add yourself as a test user while the app is in testing.
2. In Google's authorized redirect URIs, use the callback URL shown in Supabase's Google provider settings: `https://YOUR_PROJECT.supabase.co/auth/v1/callback`.
3. Put the Google client ID and secret into **Supabase → Authentication → Sign In / Providers → Google**, then enable it. Keep the client secret in Supabase.
4. In Supabase URL Configuration, set Site URL to the live website, and allow that origin's `/**` redirect pattern. Add `http://localhost:3000/**` for local testing.
5. Refresh the sign-in screen. It reads provider availability, so Google becomes available after enabling it; the frontend does not need Google's secret.

Email confirmation/recovery also needs correct redirect URLs and production email delivery. PKCE confirmation/recovery links must open in the browser/device that started the flow.

## Validation

`npm test` covers clip/caption rules, browser audio encoding, IndexedDB ownership and atomic usage updates, token validation, and isolated billing cases. `npm run build` includes the WASM assets. A real browser check is still required for decoding, AI transcription, captioned exports, downloads, and persistence. `npm run test:smoke` tests the optional legacy Node rendering path; it does not prove that WASM works.

The browser download includes FFmpeg WASM and Noto Sans; see the font's OFL license under `public/fonts/`. Review dependencies' licenses before commercial distribution. Performance, caption accuracy, and clip usefulness are not yet benchmarked against the full PRD's targets.

## Before charging customers

Complete Google/email delivery, Stripe tests, customer policies and support, account deletion, representative quality/performance testing, and a durable authorization/usage design for paid features. Vercel Hobby is restricted to non-commercial use; choose a suitable plan for a paid service. No hosting plan is upgraded automatically.

The older Docker/worker guide describes the optional server-processing alternative. It is not needed for this Vercel-only deployment.

## Private YouTube link test with hosted OpenShorts

This optional test sends creator-approved YouTube video links to the OpenShorts hosted service to generate downloadable clips. It is separate from browser-local editing and does not import the provider's project into the browser editor. A provider account and server-only `OPENSHORTS_API_KEY` are required; the hosted provider's quota, pricing, watermark, data use and retention terms apply. Verify the account's current terms and rights before enabling it.

Set production-only `OPENSHORTS_ALLOWED_EMAILS` to a comma-separated list of verified Supabase account emails and `OPENSHORTS_TOKEN_SECRET` to a random secret of at least 32 characters. Add `OPENSHORTS_API_KEY` as a sensitive production variable and redeploy. No `VITE_` prefix. Do not paste secrets in chat. The test UI appears only for allowed signed-in accounts when all settings exist. Jobs use short-lived account-bound handles; the provider reports a one-hour job retention. The UI keeps the handle in the current browser session and offers the provider's temporary HTTPS download links. If provider results do not contain a signed `download_url`, a download cannot be offered.

This is a private prototype, not a public multi-user SaaS integration: the provider account and quota are shared across the allowlist, there is no durable job store or server-enforced rate/usage ledger, and the full provider workflow must be tested with a real test account. Do not expose the shared key to public users. Normal Kick page links are not supported by this integration.
