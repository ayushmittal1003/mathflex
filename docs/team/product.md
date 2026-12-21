# Product team knowledge

## What the product team owns

Feature priorities, the learning experience, the roadmap, and turning usage data and student feedback into
specs the developer team can build.

## Product surface

- **Discovery:** home, `/chapters`, `/courses`, `/pricing`, `/plans`, `/free-practice`, `/practice`, `/blog`,
  `/leaderboard`, `/about`, `/faq`, `/book-a-call`, `/start` (Instagram ad landing), `/enquiry` (lead form).
- **Buying:** guest cart → checkout (sign in by phone OTP, Google or email) → Cashfree → `/payment/status`.
  Upsells: bundles, the ₹300 mentorship call.
- **Learning:** `/learn/[slug]` player (watch-time gating), practice sets (DPPs + PYQs), bookmarks,
  `/my-learning` (progress, daily/weekly/monthly XP charts), badges, rewards (`RewardClaim`), referrals.
- **Help:** MathMate chatbot, WhatsApp, support email, mentorship bookings (Calendly or suggested times).
- **Admin:** chapters/parts/questions, courses, coupons, banners, orders, students, leads, mentorship,
  FlexCare (chatbot knowledge + logs), analytics, rewards, team & audit log, settings.

## Where the signals are (Postgres tables)

| Question | Table(s) |
|---|---|
| Where do students drop off in a chapter? | `PartProgress` (watchedSec, videoDone, practiceDone, completedAt) |
| Which topics/questions are hardest? | `Attempt` (isCorrect, timeMs) joined to `Question` → `Part` → `Chapter` |
| Funnel: visit → cart → checkout → purchase | `AnalyticsEvent` (`page_view`, `add_to_cart`, `begin_checkout`, `purchase`, `video_play`, `search`, `chat_open`, `sign_up`, `login`) |
| What students ask for help with | `ChatLog` (question/answer) |
| Engagement and habit | `XpEvent`, `User.streak`, `User.lastActiveOn`, `UserBadge` |

## Open product decisions

- Chapter preview videos (`previewSrc`) are not wired to admin yet.
- Invoices for parents/schools.
- Leaderboard privacy (first name + initial).
- Blog and free-practice are still placeholders (`noindex`) until real content exists.

## How to write a spec

Problem (with the data that shows it) → who it affects → proposed change → success metric → what admin
needs to control → open questions. Keep it to one page. Hand it to the developer agent only after the owner agrees.
