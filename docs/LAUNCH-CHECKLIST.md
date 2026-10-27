# Before taking real customer payments

The dashboard and processing workflow are implemented. This checklist distinguishes required external setup and product hardening from working local functionality.

- [ ] Select a payment provider available to the business's actual country/entity. A US customer market does not automatically make the business eligible for a US merchant account.
- [ ] Connect and validate the $20/month recurring price, signed webhooks, portal, renewals, failed payments, cancellation, refunds, taxes, and billing disclosures.
- [ ] Put the production server behind HTTPS; set the canonical APP_URL and use production mode. Never forward the development server publicly.
- [ ] Use durable disk, private backups, tested restoration, operational monitoring, limits, and a retention policy. Replace local media storage and the single worker before scaling horizontally.
- [ ] Configure and verify the implemented Supabase email confirmation, Google sign-in, and password-recovery flows on the deployed domain. Add account deletion and user-facing policy/support contact information.
- [ ] Test real-world files, slow uploads, interrupted sessions, speech-model download failures, poor audio, accents, and browser memory limits.
- [ ] Benchmark clip usefulness, context faithfulness, captions, crop quality, rendering time, and actual cost per customer. Do not advertise unmeasured quality gates as achieved.
- [ ] Review production security and abuse controls, including request/resource limits, session management, dependency updates, and media-worker isolation.
- [ ] Add authorized platform imports only after validating access and terms. Keep upload fallbacks available.
- [ ] Review applicable US customer privacy, subscriptions, accessibility, copyright, and tax obligations with appropriate specialists.
- [ ] Review source, model, codec, font, and bundled binary licensing before redistribution.
