# Developer team knowledge

## Before writing code

- Read `AGENTS.md`: this is **Next.js 16**, whose APIs differ from older versions. Check
  `node_modules/next/dist/docs/` before using an API you are unsure of.
- Frontend: follow `design.md` (tokens in `src/app/globals.css`; it is shared with `/admin`) and
  `dipankar-design/frontend-rules.md`.
- Any new or changed **public page** must follow `seo.md` (metadata, canonical, JSON-LD, sitemap, checklist).
- Prisma: the repo ships Prisma skills in `.claude/skills/` (client API, migrate, Postgres).

## Map of the code

| Area | Where |
|---|---|
| Student site | `src/app/(site)/`: `(public)` marketing + catalogue, `(app)` browse/cart, `(focus)` login, checkout, learn |
| Admin panel | `src/app/admin/` (+ `actions.ts`), components in `src/components/admin/` |
| Server actions | `src/app/actions/` (auth, checkout, learn, practice, profile, invite, impersonation) |
| API routes | `src/app/api/`: `auth/firebase`, `auth/google`, `payments/cashfree/*`, `meta/leads`, `track`, `chat`, `files`, `revalidate`, `previews` |
| Business logic | `src/lib/`: `pricing.ts`, `payments.ts`, `cashfree.ts`, `catalog.ts`, `settings.ts`, `site-content.ts`, `lead-alerts.ts`, `access.ts`, `permissions.ts` |
| Data model | `prisma/schema.prisma`, migrations in `prisma/migrations/` |

## Rules

- Prices are **server-authoritative** (`quoteCart` in `src/lib/pricing.ts`). The client only sends ids.
- Feature switches, FAQs, home copy and chatbot settings live in the `Setting` table (`src/lib/settings.ts`
  holds defaults). Prefer adding an admin setting over hard-coding copy.
- Never weaken: Cashfree webhook signature checks, Firebase token verification, `/api/files` entitlement checks,
  role checks in `permissions.ts`, rate limits (`RateLimit` model).
- Migrations: add a new migration, never edit an applied one. `vercel-build` runs `prisma migrate deploy`
  on production builds only.
- The README still mentions Paytm in places; the live gateway is **Cashfree**.

## Workflow

1. Branch from the current working branch (today: `feature-Ayush`; `main` is far behind).
2. Make the change. Run `npm run typecheck` and `npm run lint`.
3. **Preview before anything ships:** run `npm run dev` against a local/test database
   (`npm run db:start && npm run db:migrate && npm run db:seed`) and send the owner screenshots
   (mobile 390px and desktop) of every changed page. Or push the branch and share the Vercel preview URL.
4. Only after the owner approves: open a PR. Never merge or deploy without the owner's explicit go-ahead.

## Known open items (from `dipankar-design/ayush-handoff.md`)

- Per-chapter `previewSrc` admin field for the home page "Try it before you buy it".
- No invoice backend (`/plans` says "ask support").
- 35 chapter descriptions still say "IIT Delhi & NIT Jalandhar alumni": fix in admin + `prisma/seed.ts`.
- `/leaderboard` shows full names publicly; decision pending (first name + initial recommended).
- Dark-mode/admin primary button contrast 3.66:1 (below AA).
- `src/lib/storage.ts` writes to local disk, which is not persistent on Vercel.
