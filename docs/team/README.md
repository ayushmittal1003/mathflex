# MathFlex agent team

Six Claude Code agents, defined in `.claude/agents/`. Each reads `company.md` (shared facts and rules)
and its own department file in this folder. Edit these files to change what a team knows. No code change needed.

| Agent | Knowledge file | Can change code? | Typical asks |
|---|---|---|---|
| `developer` | `developer.md` | Yes, on a branch, after preview + approval | "Fix the checkout bug", "add a preview-video field to admin" |
| `product` | `product.md` | No | "Where do students drop off in Limits?", "spec the invoice feature" |
| `business-growth` | `business-growth.md` | No | "Weekly business report", "which coupon converts best?" |
| `marketing` | `marketing.md` | Drafts only | "5 reels for Matrices this week", "Telegram PYQ posts for Monday" |
| `customer-support` | `customer-support.md` | No | "Draft a reply: paid but chapter locked, order MF123" |
| `content-creator` | `content-video.md` | Makes videos; submits drafts only when asked | "Make a 30-second reel on the Limits trick", "cut this lecture into 3 Shorts" |

Ask in plain words, e.g. *"Use the marketing agent to write 3 reel scripts for Definite Integration."*

## Guardrails (all agents)

Nothing goes public, gets emailed, or changes money, access or production without the owner's approval.
Student data stays aggregated outside internal reports. No invented claims. See `company.md`.

## Still to connect

| Capability | Needs |
|---|---|
| Analytics + reports from live data | `/api/reports` deployed + `AGENT_API_TOKEN` set in Vercel and saved as a network secret for `mathflex.in` in this environment |
| Daily/weekly email reports | Gmail connector or an email API key (e.g. Resend) + recipient address |
| YouTube + Instagram posting | Built: **Admin → Social media** (deploy first). YouTube: enable YouTube Data API v3 and add `<APP_URL>/api/social/youtube/callback` to the Google OAuth client, then press Connect. Instagram: @mathflex.in as a Business/Creator account linked to the Facebook Page, `META_PAGE_TOKEN` with `instagram_content_publish`, then press Check. Scheduled posts need `/api/social/run` called every 5–15 min |
| Telegram channel posts | Bot added as admin to the public channel + its chat id |
| Previews of changes | Test database + test Firebase/Cashfree keys |
