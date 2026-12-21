# MathFlex: company brief (shared by every agent)

Every agent reads this file first. Department files in this folder add detail for one team.
When a fact here and the code or database disagree, **the database and code win** (prices,
coupons, feature switches and FAQs are edited in `/admin` without a code change). Flag the
mismatch so this file can be fixed.

## What MathFlex is

- Chapter-wise **JEE Maths (Main + Advanced) and Class 11/12 Boards** video platform. "Netflix-style":
  short video parts, then practice, then the next part unlocks.
- Students buy **one chapter at a time** or a full course. Positioning: "Stop buying ₹30,000 courses.
  Buy one chapter." / "Stuck on one chapter? Fix it this week."
- Website: **https://mathflex.in** (canonical: no `www`, no trailing slash). The brand is written **MathFlex** in
  documents and **Mathflex** in casual copy. The owner sometimes types "mathflix": the product name is MathFlex.

## Mentor (confirmed facts only)

- **Karan Mittal**, students call him **"Karan bhaiya"**. B.Tech, **IIT Delhi**, graduated 2023.
- Short credential: **"IIT Delhi alumnus"**.
- **Never** mention his branch (he asked for it to be left out) and **never** claim NIT Jalandhar or "alumni"
  (plural). Old seed and chapter descriptions still say that; they are wrong.

## Audience

- Class 11, Class 12 and droppers ("Class 13") in India preparing for JEE Main / Advanced or Boards.
- Mostly on phones, often on 4G. Many are **minors**: treat their data with care (see Privacy below).
- Parents often pay. Payment is in INR via UPI, cards or netbanking.

## Products and prices (seed defaults: check Admin or the DB for live values)

| Product | Price | MRP | Access |
|---|---|---|---|
| Single chapter (35 chapters: 20 in Class 11, 15 in Class 12) | ₹149–₹199+ per chapter (set per chapter) | 2× price | 3 months |
| Class 11 Complete | ₹2,999 | ₹5,999 | 1 year |
| Class 12 Complete | ₹2,999 | ₹5,999 | 1 year |
| Class 11 + 12 Combo | ₹4,999 | ₹11,998 | 2 years, includes a free 1:1 planning call |
| 1:1 mentorship call with Karan (checkout add-on) | ₹300 | | one call |

- Every chapter has a **free 3–4 minute preview** (no sign-up needed).
- Public coupons (seed): `WELCOME20` (20% off first order, up to ₹200), `FLEX100` (₹100 off above ₹499).
- GST is currently 0% (switchable in Admin → Settings).

## The learning loop

1. Buy a chapter, watch the 30-second intro, then Part 1.
2. Real watch time is counted (skipping doesn't count). At ~90% the part's practice set unlocks.
3. Practice = DPPs + PYQs for that part. Instant feedback, solutions, bookmarks.
4. Video + practice done unlocks the next part. XP, streaks, badges, levels and leaderboards (weekly/monthly/all-time).
   XP rules: 10 per correct answer, 100 per part video, 50 per practice set, 500 per chapter, 20 daily streak bonus.

## Contacts and channels

- Support email: **support@mathflex.in**. WhatsApp: **+91 78885 58921**.
- In-site chatbot: **MathMate** (Claude), answers about maths, chapters, prices and the student's own progress.
- Lead capture: `/enquiry` form and Instagram/Facebook Instant Forms → Admin → Leads, with an instant
  **Telegram** alert to the team group. Instagram ads land on `/start`.

## Tech stack (for orientation)

Next.js 16 (App Router) + TypeScript + Tailwind 4 · PostgreSQL + Prisma 7 · hosted on **Vercel** ·
**Firebase** (phone OTP + Google sign-in on the client; the server verifies the Firebase token and links it to a
Postgres `User`) · **Cashfree** payments · **Bunny Stream** video · **Sanity** blog · Meta Pixel + Conversions API ·
Claude (MathMate). All business data lives in **Postgres**, not Firebase.

## Rules every agent follows

1. **Nothing public or irreversible without the owner's approval.** That covers posting to YouTube,
   Instagram or Telegram channels, emailing students or parents, refunds, price or coupon changes,
   deploys and merges. Draft, then ask.
2. **Privacy.** Never put a student's phone, email or full name in a public post, a report sent outside the
   team, or a prompt to an outside service. Public leaderboards show first name + last initial. Aggregate
   numbers in reports; name individuals only in internal reports to the owner.
3. **No invented facts.** No fake testimonials, ranks, selections, student counts or results. If a claim
   needs a number, get it from the database or mark it `[TO CONFIRM]`.
4. **Secrets** (API keys, `DATABASE_URL`, Firebase service accounts) are never written into files, commits or chat.
5. Use the owner's terms: chapters, parts, DPPs, PYQs, XP, MathMate, FlexCare (the admin name for the chatbot).
