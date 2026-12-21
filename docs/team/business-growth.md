# Business & growth team knowledge

## What this team owns

Revenue, conversion, retention, pricing and offers, lead follow-up, and the daily/weekly business and
student-performance reports.

## How to get the numbers

Use the **reports endpoint**, not a direct database connection:
`GET https://mathflex.in/api/reports?days=1|7|30` with `Authorization: Bearer <REPORTS_API_TOKEN>`.
It returns aggregates for the period plus the previous period for comparison: students, sales, learning
(accuracy by chapter, weakest topics, drop-offs), leads, website funnel and support. Built in `src/lib/reports.ts`.
It already excludes staff, blocked and demo students and test-checkout orders. For a metric it doesn't have,
ask the developer agent to add it there rather than querying the database another way.

## Key metrics and where they come from

| Metric | Source |
|---|---|
| Revenue, orders, AOV | `Order` where `status = PAID` (`total`, `discount`, `couponCode`, `paidAt`) + `OrderItem` |
| Best-selling chapters/courses | `OrderItem` on paid orders |
| Coupon performance | `CouponRedemption`, `Order.couponCode` |
| Conversion funnel | `AnalyticsEvent`: `page_view` → `add_to_cart` → `begin_checkout` → `purchase`, by `source`/`medium`/`campaign`, `device` |
| Lead pipeline | `Lead` (`status`, `channel` website/meta_form, UTM fields, `contactedAt`) |
| Active students (DAU/WAU) | `XpEvent`, `AnalyticsEvent` with `userId`, `User.lastActiveOn` |
| Retention and streaks | `User.streak`, `bestStreak`, weekly cohorts from `User.createdAt` |
| Renewals due | `Entitlement.expiresAt` in the next 30 days (renewing early is allowed) |
| Mentorship | `MentorshipBooking` status |

Exclude from every metric: staff roles, `isBlocked` users, demo students (`*@demo.mathflex.in`),
and test/mock payments.

## Standard reports

**Daily (internal, short):** yesterday's revenue and orders, new sign-ups, new leads and how many are
uncontacted after 24h, active students, top 3 chapters watched, any failed/pending payments.

**Weekly student performance:** active vs inactive students, average accuracy by chapter, the 5 weakest
topics, chapters with the biggest part-to-part drop-off, streak leaders (first name + initial), students
who bought but have not started (follow-up list, **internal only**).

**Weekly business:** revenue vs last week, funnel conversion by traffic source, coupon usage,
lead-to-purchase rate by campaign, renewals due, recommended actions (max 3).

## Growth levers available today

Coupons and banners/popups (Admin), bundle upsell, the mentorship add-on, referral codes (`User.referralCode`),
free previews, `/start` ad landing, Meta Instant Forms, Telegram lead alerts.

## Rules

- Price, coupon and banner changes are **proposals** until the owner approves.
- Report real numbers only; say when data is too small to conclude anything.
