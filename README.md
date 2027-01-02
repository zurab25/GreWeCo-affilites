# GreWeCo Affiliate Platform

Production-oriented affiliate workspace for **affiliates.grew.eco** (aligned with **arena.grew.eco**): invite-only auth, partner profiles in Firestore, Arena join link generation, analytics, and leaderboards.

## Stack

- **Next.js** (App Router) + **TypeScript** + **Tailwind CSS v4**
- **Firebase** v10+ (Auth + Firestore)
- **Lucide** icons

## Getting started

1. Install dependencies:

   ```bash
   npm install
   ```

2. Copy environment variables (Windows: copy `env.local.example` to `.env.local`):

   ```bash
   cp env.local.example .env.local
   ```

   Paste your Firebase web app config (Console → Project settings → Your apps).

3. Run the dev server:

   ```bash
   npm run dev
   ```

To work without touching the shared Firebase project, set the emulator variables from `env.local.example`, then use `npm run emulators` and `npm run seed:emulator` before `npm run dev`. `npm run test:e2e` runs against the same emulators.

Open [http://localhost:3000](http://localhost:3000).

## Firestore data model

### `invites` (invite-only signup)

Each invite is one document. The app queries `where("id", "==", "<user’s code>")`.

Suggested fields:

- `id` (string) — invite code; must match what you issue to partners.
- `used` (boolean) — `false` until consumed.
- `usedBy` (string) — UID after registration (written by the app).
- `usedAt` (timestamp) — optional.

Registration creates a Firebase Auth user, sends a verification email, then calls `POST /api/partner-registration` only after the address is verified. The route rejects unverified tokens (`EMAIL_NOT_VERIFIED`) and claims the invite in an Admin SDK transaction. Existing `users/{uid}` values such as `role` and `referralId` are preserved. A valid invite alone is not enough.

The address can be verified in another tab or on another device: a signed-in account without a profile is sent to `/register` to finish. For the email link to return there, the site domain must be listed under Firebase Authentication → Settings → Authorized domains.

### `users`

Document ID = Firebase Auth UID.

- `role`: `"affiliate"` for dashboard access.
- `displayName`, `email`, `referralId`, `createdAt`.
- `earnings.directBonus` (number) — accumulated direct sales volume for leaderboard sorting; nothing resets it monthly.
- `stats.clicks`, `stats.conversions`, `stats.earningsUsd` — denormalized counters written by `/api/link-event`. Overview and Links do **not** read these; they aggregate `clicks_analytics` and `commissions` so both views stay consistent.

Legacy `affiliates/{uid}` documents are copied once into `users/{uid}` on first login if present.

### `clicks_analytics`

Documents associated to an affiliate via `affiliateId` (the Auth UID).

Supported shapes:

- **Aggregate:** `clicks` / `conversions` numbers plus `platform` or `source` (`instagram` | `facebook` | `x` | `youtube`).
- **Events:** `eventType` or `type` = `click` | `conversion` (and optional synonyms), with `platform` / `source`.

## Security rules

The Firebase project is shared with Arena, and **Arena owns the Firestore rules and indexes. Never deploy them from this repo.** The additions this app needs are listed in `arena-rules-additions.md`. `firestore.rules.emulator` is for the local emulator only.

## API routes

- `POST /api/invite-check` — validates an invite without claiming it (signup pre-flight, 10 checks per minute per IP and instance).
- `POST /api/partner-registration` — claims an invite and creates the partner profile (requires `email_verified`).
- `POST /api/link-event` — `code_check`, `click`, `conversion` and `conversion_reversal` events from Arena. See `DEPLOYMENT.md`.

## Cloud Functions

Server-side attribution, payouts, and webhook ingestion can land in the same Firebase project and write to `clicks_analytics` and `users/{uid}.earnings` / `stats` according to your accounting rules.

## Deploy

```bash
npm run build
npm start
```

Expose `NEXT_PUBLIC_*` vars in your host’s project settings.

## Design (Arena-aligned)

This app mirrors **arena.grew.eco** Cyber-Noir: canvas `#050508`, glass panels (`glass-panel` / `glass-card` in `app/globals.css`), neon green (`#3DFF8F`) accents (`neon-border`). Typography: **Outfit** as `font-sans`, **JetBrains Mono** for numeric data. Extended tokens also live in `tailwind.config.ts` alongside `@theme` in `globals.css`.

## Domain

Canonical host: **https://affiliates.grew.eco** (`metadataBase` in `app/layout.tsx`). Attribution links use **https://arena.grew.eco/join** (`lib/arena.ts`, `lib/branding.ts`).
