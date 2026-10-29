# ClipForge

A working first version of an AI-assisted clipping studio, with a **USD $20/month Creator plan** and a **free local development mode**. Built for the US creator market.

**Current direction: Vercel only.** Follow [VERCEL-ONLY.md](docs/VERCEL-ONLY.md). Video processing and editing projects run in the browser, with optional private Cloudinary video backups, Supabase sign-in, and lightweight Vercel account/billing/storage functions. No hosted worker is required. Initial browser limits are 100 MB / 15 minutes per source and 90 seconds per export. Usage counters are advisory browser state, not a secure paid-credit ledger; complete that design before a commercial launch. The Node/Docker notes below describe the optional legacy server mode.

**Deployment update:** The app now supports Supabase Google/email authentication, email confirmation and password recovery, a Vercel-hosted website, and a separate Docker worker. Follow [the current deployment guide](docs/DEPLOYMENT.md) for cloud setup; it supersedes the older local-only deployment notes below. Managed sign-in requires the same Supabase project settings on the website and worker. Production requires managed authentication, HTTPS, and a media-signing secret; it can start without Stripe, but paid processing remains locked.

## What works

- Email/password accounts with hashed passwords and server-side sessions.
- Private MP4/MOV uploads, thumbnails, audio extraction, and a project library.
- Browser-side English speech recognition and experimental Hindi/mixed Hindi-English recognition using Transformers.js and quantized Whisper models. Each selected model downloads on first use; inference uses the visitor's hardware rather than a paid AI API. Accuracy varies, particularly on noisy or mixed-language audio, so review and edit captions before exporting.
- Timestamped SRT import as a fallback when automatic speech recognition is unavailable.
- Non-overlapping clip suggestions based on transcript hook, duration, and sentence-boundary cues. This is a deterministic ranking of an AI transcript, **not a trained multimodal highlights model or a virality predictor**.
- Editable captions, two caption styles, clip timing, horizontal crop focus, and three output formats.
- Real FFmpeg-rendered 1080p MP4 exports with burned-in captions and SRT downloads.
- Persistent processing-minute accounting that survives project deletion.
- Stripe subscription checkout, signed webhook verification, subscription-gated production processing, and a billing portal. Stripe configuration is required; no fake payment success flow.
- Responsive dashboard, project library, clip editor, styles, billing, and help screens.

## Run for free on your computer

Requirements: Node.js **22.14+**, a modern browser, and an internet connection for installation and the first model download. Chrome or Edge is recommended. More RAM and a faster processor help with longer recordings.

```sh
npm install
npm run dev
```

Open **http://localhost:3000**, create a test workspace, confirm permission to use your video, then upload it. No Stripe or AI API key is needed in development. Keep the browser tab open during transcription. The first model download can take time; the dashboard displays the current step. If it fails, use **Import SRT** in the editor.

The app stores its database, uploads, and exports in ignored `data/`. Do not upload this folder to GitHub. Use the configured address (`APP_URL`) consistently; requests from another origin are rejected. Development binds to loopback and bypasses payment gating deliberately. **Never expose development mode on the public internet.**

## The $20/month plan

The implemented Creator plan includes **150 source minutes per UTC calendar month**, no rollover, three hours of stored sources, and up to 20 stored exports per project. Uploads are limited to **1 GB / 60 minutes** and clips to **180 seconds**. These are deliberately smaller initial limits than the full PRD. Caption edits and rerenders do not consume extra source minutes. Minutes are charged once on first successful transcript save; deleting media does not refund them. Production upload, transcript generation completion, rendering, and MP4 downloads require an active or trialing subscription.

Development access is unrestricted by payments but retains the 150-minute processing allowance for testing. A local development account is not a real paid subscription.

## Connect real subscriptions

1. Copy `.env.example` to `.env` locally. Keep credentials private.
2. In Stripe, create a **recurring USD $20 price, billed every one month**. The server verifies this exact configuration before starting checkout.
3. Set `STRIPE_SECRET_KEY`, `STRIPE_PRICE_ID`, and `STRIPE_WEBHOOK_SECRET`.
4. Configure a webhook at `https://YOUR_DOMAIN/api/billing/webhook` for `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, and `customer.subscription.deleted`.
5. Enable Stripe's customer portal for subscription cancellation and payment details.
6. Test checkout, payment failure, cancellation, renewal, and webhook retries in Stripe test mode before using live credentials.
7. Set `NODE_ENV=production` and `APP_URL=https://YOUR_DOMAIN`, run `npm run build`, then `npm start` behind HTTPS.

Checkout redirects never grant access. Verified webhooks retrieve the current subscription and update the local entitlement. Use **Refresh account** after checkout if webhook delivery is still pending. Production refuses to start without HTTPS and the required billing settings. Live billing has not been tested without your own Stripe account.

## Can the business be completely free to run?

The code and local AI approach avoid a paid AI API, but serving customers still consumes compute, storage, bandwidth, and electricity. A domain or reliable hosting may cost money. Stripe charges transaction fees and may charge additional fees for subscription billing. Free hosting tiers generally do not fit long-running FFmpeg jobs and persistent large uploads. This release runs on a persistent Node server with a local video worker; it is not a static GitHub Pages site or a serverless function.

Current official references: [Stripe pricing](https://stripe.com/pricing), [Transformers.js](https://github.com/huggingface/transformers.js).

## Checks

```sh
npm test
npm run test:smoke
npm run build
```

The smoke check starts an isolated server on port 3111 with temporary storage, generates a synthetic test recording, registers test accounts, checks project isolation and invalid transcripts, renders a real captioned 1080p clip, verifies downloads, confirms CSRF rejection and absent-payment handling, and verifies that deletion does not reset usage. It removes only its own temporary test data. No external AI inference or live Stripe charge is included in that test.

## Current limits and next work

This is an **alpha**, not a launch-ready subscription business:

- YouTube/Kick link importing is visibly unavailable. Upload the original recording. Approved import integrations are future work; the app does not bypass platform restrictions.
- Framing is a manually adjustable crop. Automatic face/speaker tracking, visual gameplay highlights, translation, direct posting, and collaboration are not implemented.
- The fast Whisper model is useful for previews but needs human correction. No benchmark supports the full PRD's quality/performance targets yet. Transcription runs in the current tab and can stop if the tab closes.
- The upload endpoint is not resumable. Original recordings remain local to this server, but captions/transcription models are downloaded from third-party model/CDN hosts. Google Fonts is used for typography.
- A single worker processes one upload-preparation or render job at a time. Use one server instance with persistent disk; multiple replicas sharing this SQLite file are unsupported. Distributed jobs and object storage are future work.
- Supabase email verification and password recovery flows are implemented; complete their live provider/redirect/SMTP setup and validation. Add account deletion, automated retention, legal/privacy documentation, backups and restore tests, abuse controls, and security/operational review before public launch.
- Persistent storage has no automated expiry yet. Delete projects explicitly. Data backups, if you make them, need their own deletion policy.
- Saved edits and project transcripts persist; individual edited clip ranges and export-option selections currently live in the open browser session. Export history is stored server-side, but the UI presents the current export only.
- Performance and device compatibility require testing on representative real recordings. Review source-context accuracy, names, crop quality, and captions before posting.

## Project structure

```text
src/                 React UI, subtitle import, browser transcription worker
server/index.js      Authentication, projects, usage, billing, API, serving
server/media.js      FFmpeg preparation and captioned rendering
server/clips.js      Candidate selection and ASS/SRT formatting
server/store.js      SQLite schema and storage helpers
tests/               Unit checks and isolated media integration check
docs/                Product and launch planning
```

FFmpeg is supplied by `ffmpeg-static`; `FFMPEG_PATH` can point to your own compatible binary. If redistributing binaries, review the exact FFmpeg build's license and all dependency/model licenses first. No software license has been selected for this repository's own code.

## Cloudinary backups on Vercel

The browser studio can back up source videos and rendered MP4 clips to Cloudinary while keeping transcription and rendering in the browser. Set these **server-only** Vercel variables, then deploy:

- `CLOUDINARY_CLOUD_NAME`
- `CLOUDINARY_API_KEY`
- `CLOUDINARY_API_SECRET` (sensitive; never prefix it with `VITE_`)

`APP_URL` must match the production website origin. Rotate any secret shared in chat before saving its replacement in Vercel. No unsigned upload preset is required.

Signed-in users upload directly to Cloudinary using signed, fixed asset IDs under their own account namespace. Videos use authenticated delivery. The My projects cloud library offers temporary private downloads and explicit deletion. Source videos and completed exports back up automatically when connected; existing local videos have a Save cloud copy button. A failed backup preserves the local result. Deleting a local project leaves its cloud copies; delete those separately in the cloud library.

Cloud backups contain video files only. Transcripts, edits, project metadata, and the advisory usage counter remain browser-local. Download a cloud original and upload it again to start a new editing session on another device. Keep the tab open during uploads. Cloudinary storage and bandwidth quotas apply; this integration does not guarantee free operation.

The browser checks a 100 MB file limit and the server deletes oversized files during confirmation. A signed upload ticket cannot enforce a trustworthy total size or paid storage allowance before upload. Add durable server-side quotas, rate limits, reconciliation of abandoned uploads, and retention before opening paid storage to the public.
