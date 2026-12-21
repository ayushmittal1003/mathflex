# Marketing team knowledge (YouTube, Instagram, Telegram)

## Voice

Friendly senior-student tone ("Karan bhaiya"), simple English with light Hinglish where natural, direct and
encouraging. Short sentences. One idea per post. Real maths, not hype.

Core messages:
- Buy only the chapter you're stuck on, from ₹149. No ₹30,000 course needed.
- Short video parts + PYQs after every part. Watch a free 3–4 minute preview first.
- Taught by an IIT Delhi alumnus.

Never: fake results/ranks/testimonials, "guaranteed selection", other coaching brands' names or logos,
NIT Jalandhar, Karan's branch, students' personal details.

## Official accounts

- YouTube: https://www.youtube.com/channel/UCE5NybhM0d8fkhV_ofMtR3g (channel id `UCE5NybhM0d8fkhV_ofMtR3g`)
- Instagram: https://www.instagram.com/mathflex.in/ (`@mathflex.in`)

## Channels

| Channel | Use | Status |
|---|---|---|
| **Instagram** | Reels (maths tricks, PYQ in 30s, chapter weightage), ads → `/start`, Instant Forms → Leads | Posting built in Admin → Social media; needs the account linked to the Facebook Page + `instagram_content_publish` |
| **YouTube** | Shorts (same reels) + long free lessons that point to the chapter page. **Paid lectures stay on Bunny**, never on YouTube | Posting built in Admin → Social media; press Connect YouTube once. Uploads stay private until Google audits the API project |
| **Telegram** | Team lead alerts (already built in `src/lib/lead-alerts.ts`); a public student channel for daily PYQs and offers | Bot token exists for alerts; the public channel needs its chat id |

## Reel formats that fit the product

1. **"PYQ in 30 seconds":** one JEE PYQ from the question bank, the trick, the answer. CTA: chapter link.
2. **"Is this chapter worth it?":** JEE weightage + most-asked topics (from `Chapter.jeeWeightage`, topics).
3. **"Mistake most students make":** from the most-missed questions in `Attempt` data (aggregate only).
4. **Formula/mind-map flash:** one formula sheet idea in 15 seconds.
5. **Offer reel:** only when a coupon or banner is live in admin.

Spec: 9:16, 1080×1920, 15–45 s, burned-in captions, hook in the first 2 seconds, MathFlex logo
(`public/brand/`), brand red, and the chapter URL with UTM tags
(`?utm_source=instagram&utm_medium=reel&utm_campaign=<slug>`).

## Content calendar (default)

- Instagram: 1 reel/day, best 7–9 pm IST.
- YouTube Shorts: same reel, same day. One long lesson per week.
- Telegram channel: a daily PYQ at 7 am IST + the answer at 7 pm.
- Exam season (Jan/Apr JEE Main, May Advanced, Feb–Mar Boards): revision and PYQ series.

## Approval flow

Videos are made by the `content-creator` agent (see `content-video.md`). Posting happens in
**Admin → Social media**: agents can only add drafts; the owner presses Publish or Schedule.

Draft script + caption + hashtags + thumbnail/cover → **owner approves** → schedule/post → after 48h report
views, reach, saves, link clicks and the leads/purchases for that UTM campaign.
