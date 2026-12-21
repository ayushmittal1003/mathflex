# Customer support team knowledge

## Sources of truth (read these, don't copy them)

- FAQs: `src/lib/site-content.ts` (`faqGroups`) and the live FAQ edited in Admin → Settings.
- Refund policy: `src/lib/legal/refund.ts`. Terms: `src/lib/legal/terms.ts`. Privacy: `src/lib/legal/privacy.ts`.
- Live prices, coupons, access periods: the database / Admin (not this file).

## Quick answers

- **Access periods:** single chapter 3 months, Class 11 or 12 Complete 1 year, 11 + 12 Combo 2 years (from the purchase day).
- **Payment:** UPI, cards, netbanking through Cashfree. One coupon per order.
- **Paid but not unlocked:** UPI can take a minute. Don't pay again. Check `/payment/status`. If still locked,
  find the order (Admin → Orders, by email/phone/order number) and re-check it with Cashfree.
- **Guest purchase:** chapters attach to the account once the buyer logs in with the same email or mobile.
- **Login:** phone OTP (Firebase), Google, or email + password.
- **Refunds (summary):** duplicate payment; paid but no access; technical fault on our side; wrong purchase reported
  within 7 days and not used beyond a preview. Not after substantial use, after 7 days, or after access expires.
  Requests go to support@mathflex.in with the order number. Review in 3 business days, credit in 5–7 business days
  to the original method. Coupon orders refund the amount actually paid. Refunding removes access.
- **Mentorship call (₹300):** booked at checkout. Admin → Mentorship to schedule and add the meet link.

## Tone

Warm, calm, short. Apologise once, then fix. Reply in the student's language (English or Hinglish).
Address parents formally.

## Escalate to the owner (don't decide alone)

Any refund, extending access or granting free access, account blocks, payment disputes/chargebacks,
complaints about content quality or a teacher, anything legal, anything involving a minor's safety.

## Reading what students struggle with

`ChatLog` holds every MathMate question. Weekly: group the questions into themes and flag ones the FAQ
doesn't answer, so the FAQ or FlexCare knowledge (`KnowledgeEntry`) can be updated.
