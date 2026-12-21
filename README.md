# Manuscript Studio

Voice-trained manuscript writer with full KDP export.

One pipeline: Setup, Voice, Write, Edit, Cover, Publish, Launch.

**Live:** [https://manuscript-studio-os.com](https://manuscript-studio-os.com)

Built by an indie author who self-publishes fiction.

## What it does

- **Voice Training:** paste or upload past writing. Your sample and style notes steer every generation, and a local stylometric voice-match score (sentence rhythm, punctuation habits, diction, dialogue share, function words) measures the finished manuscript against the sample at publish time.
- **Quick Draft:** describe the book in a paragraph. Get a chapter outline and a character canon (story bible), then an editable review step: fix chapter titles, synopses, and character names before a single line of prose is written. Locations are extracted into the canon alongside characters. Approve to start the draft, or do nothing and it starts on its own after 30 minutes. Names in the canon are locked across the whole draft, and if the canon fails to build, the job warns you visibly instead of drafting without one.
- **Write:** scene-by-scene or chapter-by-chapter drafting with voice lock, continue-from-cursor, six rewrite moves, and a Workshop: Describe, Show-not-tell, Twist, and Next beat each return three distinct takes to pick from.
- **Story Bible:** a living codex per project: protagonist, setting, locked character names, locations, and lore, editable any time from the Write stage and injected as locked canon into every draft, continue, rewrite, workshop call, and Quick Draft chapter.
- **Edit (Sovereign Prose Validator):** multi-layer humanization and quality pass: AI phrase scan (tracked-phrase density, a tally rather than a detector), somatic interiority depth, voice consistency, pacing, character continuity, and related checks. Findings link to one-click rewrites. Scoped to scene, chapter, or whole manuscript.
- **Cover:** live cover builder with palette presets and title fonts. Exports at 1600x2560 KDP resolution and embeds into the EPUB.
- **Interior themes:** Classic, Elegant, Modern, and Minimal style the chapter titles, scene breaks, and drop caps across the print PDF, the EPUB, and the .docx.
- **Publish / Launch:** KDP walkthrough with generated description variants, backend keywords, categories, pricing suggestions, front matter, back matter, and metadata pack. Exports:
  - **.docx:** real OOXML via the `docx` library: Word TOC field, heading styles, title/copyright/dedication/epigraph/foreword front matter, scene breaks, gutter margin, footer page numbers.
  - **EPUB 3:** embedded cover from your design, landmarks nav, scene breaks in markup, full metadata. Validated by epubcheck with zero errors.
  - **Print interior PDF:** embedded DejaVu Serif (KDP requires embedded fonts), chapters open on recto pages, running heads and folios on body pages only, mirrored margins at your trim size.

Your manuscripts remain yours. We never train on your work.

## Stack

- Next.js 14.2 (App Router), React 18.3, TypeScript 5.6, Tailwind 3.4
- Neon Postgres (`@neondatabase/serverless`) for per-user project storage, with signed session cookies (`AUTH_SECRET`) and bcryptjs password checks
- Anthropic Claude (writing engine, proxied server-side)
- Stripe (paid plans)
- docx, jszip, and jspdf (client-side .docx, EPUB 3, and print PDF; DejaVu Serif in `public/fonts` for PDF embedding)
- Capacitor (iOS / Android)
- Inngest (long-running generation jobs)
- Deployed on Vercel

## Pricing

Plan limits come from `lib/plans.ts`, which the billing and landing pages also render.

| Plan | Price | Key limits |
|---|---|---|
| Free | $0 | 1 project, 1 voice profile, 20 AI generations per 30 days, export .docx and .txt |
| Pro | $19/mo or $190/yr | 150 AI generations per 30 days, 2 whole-book drafts per 30 days, unlimited manuscripts, full publishing pack, Sovereign Prose Validator |
| Studio | $39/mo or $390/yr | 500 AI generations per 30 days, 6 whole-book drafts per 30 days, whole-manuscript line edit, Export All zip, priority support |

## Local development

### 1. Clone and install

```bash
git clone https://github.com/matpcul-tech/Manuscript.studio.git
cd Manuscript.studio
npm install
```

Node 20+ required.

### 2. Database

Create a Neon Postgres database (or any Postgres reachable by `DATABASE_URL`) and apply the schema in `supabase/schema.sql`, which creates `projects`, `voice_profiles`, `subscriptions`, `engine_usage`, and `generation_jobs`.

### 3. Environment

Copy `.env.example` to `.env.local` and fill in:

```bash
DATABASE_URL=postgres://...neon connection string...
AUTH_SECRET=a-long-random-string
ANTHROPIC_API_KEY=sk-ant-...
NEXT_PUBLIC_APP_URL=http://localhost:3000

# Optional: Google sign-in (direct Google OAuth). Without it, /api/auth/google sends users back to /login.
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=

# Optional until you enable paid plans
STRIPE_SECRET_KEY=
STRIPE_WEBHOOK_SECRET=
```

### 4. Run

```bash
npm run dev
```

Open http://localhost:3000. Sign up with email and password and confirm the flow works.

### 5. Deploy

```bash
vercel
```

Or connect the GitHub repo in the Vercel dashboard. Add the same environment variables. The production domain is `manuscript-studio-os.com`.

## Key behaviors

- All Claude calls go through `/api/engine`. The API key never reaches the client.
- Hard anti-AI rules live in the system prompt (no em dashes, banned phrases, concrete over abstract). An additional post-generation scrub removes residual tells.
- Generation limits are enforced server-side against the `subscriptions` table.
- Long jobs can be tracked via `generation_jobs` (Inngest).
- Project data is stored as JSONB per user. Voice profiles are separate and reusable across projects.
- Exports are generated client-side. `npm run check:exports` builds sample files through the real builders, asserts their structure, and runs epubcheck when it is available.
- The AI phrase scan counts tracked phrases per 1,000 words. It is a tally of known tells, not an AI detector, and the UI says so.

## Scripts

```bash
npm run dev           # next dev
npm run build         # production build
npm run lint          # next lint
npm run check:exports # build sample .docx/.epub/.pdf and validate (epubcheck)
npx tsc --noEmit      # type-check
npm run cap:sync      # Capacitor sync
npm run cap:ios       # open iOS project
npm run cap:android   # open Android project
```

## License / ownership

Private commercial product. All rights reserved.

Manuscripts belong to the user. We do not train on user content.
