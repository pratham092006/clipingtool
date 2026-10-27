# Product Requirements Document: AI Clipping Tool

**Working name:** ClipForge AI (name and trademark availability unverified)  
**Version:** 1.0 — proposed product specification  
**Date:** October 27, 2026  
**Initial market:** United States; architecture ready for later international expansion  
**Initial experience:** Desktop-first web application with mobile review and downloads

All limits, prices, performance targets, and launch thresholds below are proposed requirements to validate during development. They are not claims about an existing product.

## 1. Product vision

Turn a long video into a small collection of compelling, accurate, professionally formatted short videos suitable for YouTube Shorts, Instagram Reels, TikTok, and similar destinations.

A creator uploads a recording or supplies a supported video link, chooses their goal and style, and receives ranked clips with editable captions and automatic vertical framing. They can review, make quick changes, and download finished videos without learning a professional editing application.

**Core promise:** “Find the moments worth sharing. Turn them into clips ready to post.”

Success means less editing time and more usable clips. The product must not promise guaranteed virality, views, income, or perfect transcription.

## 2. Target users and launch focus

| Audience | Primary need | Priority |
|---|---|---|
| Podcasters and interview creators | Extract complete ideas and compelling exchanges from long episodes | Primary launch audience |
| Educators, coaches, and business creators | Turn tutorials, webinars, and commentary into clear standalone lessons | Primary launch audience |
| Streamers, including Kick creators | Find reactions, funny moments, and gameplay highlights | Expansion audience; requires visual-event evaluation |
| Agencies and social media teams | Produce consistent clips across clients and brands | Expansion audience |

Launch with English speech-led recordings. Accept streamer recordings in the MVP, but label gameplay and mostly nonverbal highlight detection as beta until quality is validated. Do not assume a speech-only model can reliably identify gameplay highlights.

**Positioning:** Quality of selection, faithful captions, reliable framing, and fast review should distinguish the product. Validate this positioning with creator interviews and blind output comparisons before using competitive claims in marketing.

## 3. User problems

- Finding strong moments requires watching hours of footage.
- Random short segments often lack a hook, context, or payoff.
- Landscape-to-vertical conversion can crop out speakers, demonstrations, or gameplay.
- Caption errors and distracting animation reduce perceived quality.
- Creators need consistent output across platforms without repeated manual formatting.
- Failed imports, unexplained delays, and confusing credits undermine trust.

## 4. Primary user journey

1. Sign up and select a content type: podcast, interview, tutorial, commentary, or stream.
2. Upload a file or paste a link. The application identifies whether that source is supported.
3. Review the source duration, processing allowance required, and expected processing range. Confirm the right to use the content.
4. Choose destination, preferred clip length, desired number of clips, caption style, and optional instructions such as “find practical business advice.”
5. Start processing and see clear progress: importing, transcribing, finding moments, framing, preparing previews.
6. Review ranked clips. Each card shows a preview, duration, source timestamps, a suggested title, and a short selection explanation.
7. Open a clip, correct captions, adjust its start/end and framing, and preview the final layout.
8. Export selected clips individually or as a batch. Download videos and optional subtitle files.

**Example:** A creator uploads a 60-minute interview, requests five 30–60 second clips, and receives five distinct exchanges with complete ideas, speaker-aware framing, readable captions, and editable titles. If only three strong moments exist, the application returns three and explains why.

## 5. MVP scope and functional requirements

Priority definitions: **P0** is required for public launch; **P1** follows a successful beta; **P2** is a later expansion.

### 5.1 Importing videos — P0

- Support resumable MP4 and MOV uploads; inspect the actual media rather than trusting the filename.
- Proposed initial limits: two hours or 5 GB per source, whichever is reached first. Display limits before upload; validate them against infrastructure costs during beta.
- Support downloadable HTTPS media URLs where access and processing are authorized. Handle redirects and expiring links with clear errors.
- Detect YouTube, Kick, and other platform links. Separate link recognition from actual permission and ability to import the media.
- Maintain a source-support registry with statuses: supported, connection required, temporarily unavailable, or upload required. Show the status before charging processing allowance.
- YouTube and Kick media import are P1 integrations gated on an authorized access method and platform review. When unavailable, preserve entered project settings and ask for the creator's source recording.
- Never present account connection or a rights checkbox as proof that a platform permits automated downloading.
- Explain unsupported, private, deleted, expired, region-restricted, and corrupt-source failures in plain language.
- Reject DRM-protected sources and access-control circumvention. Do not request platform passwords.

**Acceptance:** Upload interruptions can resume without restarting the complete transfer. An unsupported link produces an actionable fallback and consumes no processing allowance. Corrupt media fails before transcription begins.

### 5.2 AI clip discovery — P0

- Analyze timestamped speech, topic boundaries, speaker changes, silence, scene changes, and available visual/audio signals.
- Rank candidates by hook strength, clarity without surrounding context, payoff, relevance to the user’s request, and technical quality.
- Default to 30–60 second clips; offer 15–30, 30–60, 60–90, and custom 15–180 second ranges. Warn when a destination preset does not accept a chosen length.
- Let users request 3, 5, or 10 clips, subject to available material and plan limits.
- Favor complete sentences and coherent exchanges. Preserve setup when needed to understand a joke, claim, or answer.
- Avoid near-duplicate clips and repeated takes. Explain when quality constraints produce fewer clips than requested.
- Show a relative recommendation label and a one-sentence reason, such as “A clear answer with a strong opening and practical takeaway.” Any numeric score must be labeled as a ranking signal, not a probability of going viral.
- Preserve source timestamps and let users inspect surrounding context.
- Avoid assembling separate statements in a way that changes their meaning. Titles and summaries must reflect the actual clip.

**Acceptance:** Each recommendation maps to playable source footage. Boundary adjustment is available for every clip. Automated and human evaluation checks completeness, relevance, duplication, and misleading edits.

### 5.3 Captions and transcript — P0

- Generate English captions with word timestamps, punctuation, and speaker segmentation where reliable.
- Provide at least three polished presets: clean, word-highlighted, and bold creator style.
- Allow changes to words, font, size, color, outline/background, line breaks, position, animation, and profanity display.
- Default to one or two readable lines, with platform-specific safe-area guides that users can override.
- Provide a project glossary for names, brands, and specialist vocabulary.
- Mark uncertain words for review where confidence is available; do not invent speech during silence.
- Support burned-in captions plus SRT and VTT downloads. Export caption corrections consistently across all formats.
- Caption edits change displayed text; they must not silently change or regenerate the spoken audio.

**Acceptance:** Correcting a word updates preview and export. Captions follow clip trimming, stay inside the chosen safe area, and remain synchronized after edits.

### 5.4 Automatic framing and layouts — P0

- Offer 9:16 vertical by default, plus 1:1 square and 16:9 landscape exports.
- Track the active speaker while avoiding rapid, distracting reframing.
- Offer single-speaker crop, two-speaker split screen, and fit-with-background layouts.
- Preserve slides, screen demonstrations, and gameplay where cropping would remove essential information. Fall back to a fit layout when tracking confidence is low.
- Allow manual crop adjustment and saved framing positions for sections of a clip.
- Warn when the source crop will look soft at the requested resolution. Never describe upscaled footage as recovered native detail.

**Acceptance:** A user can correct any automatic crop. Layout changes preserve caption readability. Benchmark review includes speaker movement, multiple faces, screen shares, and footage without faces.

### 5.5 Lightweight editor — P0

- Provide a video preview, timestamped transcript, simple timeline, caption panel, and layout controls.
- Allow precise start/end adjustment, transcript navigation, and manual clip creation from the original recording.
- Provide undo/redo, autosave, and clear saved/saving/error states.
- Let users duplicate a clip to try another format without changing the original.
- Suggest an editable clip title and post description grounded in the clip; hashtags are optional.
- Keep previews representative of the final export, including fonts, timing, crop, and safe areas.

### 5.6 Export and project library — P0

- Export MP4 using H.264 video and AAC audio; default to 1080 × 1920 for vertical output when suitable for the source.
- Preserve source cadence where practical and maintain audio/video synchronization.
- Offer optional gentle loudness leveling and noise reduction with a preview; avoid distortion and aggressive processing.
- Provide configurable platform presets. Treat preset specifications as maintained product data, not permanent assumptions.
- Support individual downloads, batch ZIP downloads, export progress, cancellation, and retry.
- Save source references, clips, edit versions, thumbnails, and export history in a private project library.
- Paid exports contain no product watermark; any trial watermark is disclosed before rendering.
- Direct publishing and scheduling are P1 and depend on each platform's approval and supported interfaces.

### 5.7 Accounts, usage, and billing — P0

- Offer email sign-in and Google sign-in, account recovery, project deletion, and account deletion.
- Display remaining processing minutes, storage, retention periods, and plan limits clearly.
- Reserve usage before processing and settle it only once; retries after internal failures must not create duplicate charges.
- Show the exact allowance required before starting. Regenerating or reanalyzing a project must disclose any additional allowance before it runs.
- Basic caption edits and rerendering the same clip should not consume source-processing minutes; enforce disclosed export limits separately if necessary.
- Provide self-service subscription management, cancellation, receipts, and a support route.

## 6. What “high quality” means

Use a documented benchmark of at least 100 rights-cleared English recordings spanning podcasts, interviews, tutorials, accents, noisy audio, multiple speakers, screen shares, and stream recordings. Include longer recordings and weak source material. Keep a separate held-out set for launch evaluation.

The following are proposed launch gates, measured on published test conditions:

| Dimension | Proposed target | Measurement |
|---|---|---|
| Useful recommendations | At least 70% of top-five clips rated publishable with minor edits | Two independent reviewers using a fixed rubric; report by content type |
| Meaning and context | Zero severe misleading edits in the held-out launch review | Compare clips with surrounding source context; severe failures block release |
| Caption accuracy | Median word error rate ≤5% on clean English speech | Human reference transcripts; separately report accent/noise subsets |
| Caption timing | 95% of evaluated word onsets within 200 ms of reference | Timestamp evaluation against an annotated subset |
| Framing quality | At least 95% of sampled supported-layout shots retain the essential subject | Human review across representative visual cases |
| Export correctness | At least 99% of valid export jobs complete successfully | Exclude user cancellation; report failure categories |
| Audio/video sync | No more than 100 ms absolute offset on evaluated exports | Playback and alignment checks |
| Processing speed | First candidate previews within 10 minutes at p90 for a 60-minute 1080p source | Measure after ingestion completes, including queue time; benchmark under stated concurrency |
| Rendering speed | A 60-second 1080p clip exports within 2 minutes at p90 | Includes render queue time under stated concurrency |
| Availability | 99.5% monthly for core app and job submission | Report external connector outages separately |

For selection reviews, “minor edits” means caption corrections or small trim/crop adjustments that take no more than two minutes per clip. Also record actual edit time, disagreement between reviewers, and failure patterns. Use weaker results to narrow advertised support rather than averaging away poor performance for a content category.

## 7. Experience and accessibility requirements

- Use a calm, polished interface with a prominent “Upload video or paste a link” entry point.
- Show clip previews early and make the primary action on each screen obvious.
- Use US English and USD for the initial market; support local date/time display and preserve original-language names accurately.
- Support keyboard navigation, visible focus, readable contrast, labeled controls, reduced motion, and responsive layouts. Target WCAG 2.2 AA for the core application and validate before launch.
- Let users leave the page while processing continues. Show completion in the app; offer opt-in email notifications.
- Do not display fabricated progress percentages or precise completion times without reliable estimates.
- On mobile, prioritize project review and downloads; validate full editing separately before advertising it as supported.

## 8. System design and operational requirements

Use an asynchronous pipeline: ingest and validate → create editing proxies and audio → transcribe and align → detect scenes/speakers → generate and rank candidates → produce previews → apply edits → render exports.

- Separate the web application from media-processing workers so long jobs do not block normal navigation.
- Store originals and exports in private object storage; use short-lived authorized download links.
- Track projects, source assets, transcript versions, clip ranges, edit decisions, jobs, usage reservations, and exports in a database.
- Make jobs retryable and idempotent; preserve completed stages, prevent duplicate outputs/charges, and handle cancellation cleanly.
- Keep model and media-provider adapters replaceable. Record model/prompt versions for quality evaluation without logging private footage or full transcripts by default.
- Monitor queue age, processing time, model failures, render failures, storage use, and cost per source minute.
- Validate remote URLs against server-side request forgery, including redirects and private network destinations. Apply fetch, file-size, and duration limits.
- Process untrusted media in isolated workers with restricted permissions. Enforce project access on every read, edit, export, and download.

## 9. Privacy, ownership, and launch readiness

These are product requirements; specialist review must determine applicable US legal obligations before public launch.

- Users retain ownership of their content and confirm they have permission to process and repurpose it.
- Projects are private by default. Share links, if added later, require an explicit action and revocation controls.
- Do not use private customer media to train models without a separate opt-in. Select processing providers whose contractual data use and retention terms support the product's promise.
- Encrypt data in transit and at rest; restrict employee access and audit administrative access.
- Proposed retention: trial originals/exports expire after 7 days; paid originals after 30 days, exports after 90 days. Show expiry dates and allow earlier deletion. Validate these windows against user research and storage economics.
- On project deletion, revoke access immediately and purge active media and derivatives within 7 days; document any backup expiry, proposed at no more than 30 days. Apply required exceptions only through reviewed policy.
- Before launch, prepare privacy terms, subscription disclosures, content reporting/takedown processes, incident response, and a documented assessment of applicable US privacy and accessibility requirements.
- An AI score must not imply rights clearance, monetization eligibility, or platform approval.

## 10. Proposed business model

Treat the following as pricing experiments, not validated market prices:

| Plan | Monthly price hypothesis | Included source minutes | Audience |
|---|---:|---:|---|
| Trial | $0, one-time | 30 total | Evaluate output quality; watermarked previews/exports |
| Creator | $20 | 150/month | Individual creators |
| Pro | $49 | 600/month | Frequent creators; priority queue and brand presets when available |
| Team, P1 | $99 | 1,500/month shared | Small teams; three seats and collaboration when available |

Validate pricing against transcription, visual analysis, model usage, rendering, retries, storage, downloads, support, and payment costs. Do not launch a tier if its included usage makes the business uneconomic. Define overages, rollover, export limits, storage caps, and expiry before enabling checkout. Never charge automatic overages without explicit opt-in.

## 11. Success metrics and instrumentation

**Primary metric:** Weekly creators exporting at least three clips they rate as usable.

| Metric | Initial hypothesis |
|---|---|
| Activation: new users who export a clip within 24 hours | ≥40% |
| Successful first projects that lead to an export | ≥60% |
| Median user editing time per exported clip | ≤2 minutes |
| Week-four retention among activated creators | ≥25% |
| Trial-to-paid conversion within 30 days | ≥5% |
| Contribution margin after variable processing costs | ≥65% per paid tier at expected usage |

Track source submission, validation failure, job start/completion, recommendation preview, clip rejection and reason, editor changes, export completion/download, payment, cancellation, and deletion. Deduplicate events and segment metrics by source type, content category, recording length, and plan. Include a simple “Was this clip useful?” prompt and optional reasons. External views and retention become P1 metrics only where users authorize access and platforms support it.

## 12. Delivery plan and release gates

### Phase 1 — feasibility and quality baseline

Interview target creators, obtain rights-cleared benchmark footage, validate processing costs, prototype caption/framing/selection quality, and investigate approved YouTube/Kick import routes. Exit when a file-to-export prototype works, costs are measured, and unsupported integration promises have been removed from launch marketing.

### Phase 2 — private MVP

Implement P0 uploads and authorized direct URLs, clip discovery, captions, framing, editor, exports, project library, usage accounting, and deletion. Run a private beta with approximately 20–30 US creators across the primary launch audiences.

### Phase 3 — public launch

Enable paid plans after quality gates pass, billing failure/retry behavior is verified, access controls and deletion are tested, representative concurrent processing is exercised, and support and incident response are ready. Resolve severe meaning-distortion failures before release.

### Phase 4 — expansion

Prioritize approved platform imports, stronger visual-event detection for streams, saved brand kits, team review, direct publishing, scheduling, translation, and additional markets based on measured demand.

No delivery date is committed until staffing, provider choices, integration feasibility, and performance costs are validated.

## 13. Deferred features and major risks

**P1:** Approved YouTube/Kick connectors, cloud-drive imports, direct publishing, team workspaces, brand kits, transcript-based deletion, optional silence removal, and opt-in content analytics.

**P2:** Livestream clipping, multilingual dubbing, auto-added licensed B-roll/music, advanced motion graphics, native mobile apps, and a public developer API.

| Risk | Required response |
|---|---|
| Platform links cannot be imported reliably or permissibly | Gate each connector; preserve upload fallback and accurate source-support messaging |
| Attractive clips change the speaker's meaning | Inspect surrounding context, preserve provenance, and require user preview before export/publishing |
| Captions fail on names, accents, or noisy speech | Glossaries, editable text, confidence cues, and separate benchmark reporting |
| Stream highlights perform poorly | Evaluate visual/audio events separately; limit claims until category-specific quality passes |
| Processing becomes too expensive | Cost instrumentation, disclosed limits, staged processing, and tier economics gates |
| Automatic crops hide key content | Confidence-based fallback layouts and manual framing controls |
| Social platform rules change | Versioned presets and connector maintenance with a clear owner |

## 14. Decisions to validate before implementation lock

The recommended defaults are a desktop-first web app, US English launch, speech-led content as the primary use case, 1080p exports, and downloads before direct publishing. Validate the following next: available team and budget; whether approved platform-link import is essential for launch; real typical recording lengths; acceptable waiting time; preferred creator segment; model-provider data terms; and willingness to pay for the proposed plans.

## 15. Source notes for external platform constraints

Reviewed October 27, 2026. These sources inform platform-dependent requirements; they do not establish that this product has received platform approval.

- YouTube API policies restrict downloading/importing/storing audiovisual content without prior written approval. A generic YouTube API connection is therefore not a sufficient media-import plan. [YouTube API Services Developer Policies](https://developers.google.com/youtube/terms/developer-policies).
- Kick's service rules restrict scraping, automated access, and unauthorized methods of accessing content. Kick importing requires a verified authorized approach. [Kick Terms of Service](https://kick.com/terms-of-service).
- YouTube documents square or vertical Shorts up to three minutes under its eligibility rules. Keep the Shorts export preset within the applicable current rules. [Understand three-minute YouTube Shorts](https://support.google.com/youtube/answer/15424877?hl=en).
- TikTok's official creative guidance recommends full-screen vertical 9:16 presentation. The proposed 1080 × 1920 export is a product quality default; validate actual upload and publishing constraints separately for every destination. [TikTok Creative Playbook](https://ads.tiktok.com/business/library/SMB_Creative_Playbook_External.pdf).

