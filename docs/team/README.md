# MathFlex agent team

Five Claude Code agents, defined in `.claude/agents/`. Each reads `company.md` (shared facts and rules)
and its own department file in this folder. Edit these files to change what a team knows. No code change needed.

| Agent | Knowledge file | Can change code? | Typical asks |
|---|---|---|---|
| `developer` | `developer.md` | Yes, on a branch, after preview + approval | "Fix the checkout bug", "add a preview-video field to admin" |
| `product` | `product.md` | No | "Where do students drop off in Limits?", "spec the invoice feature" |
| `business-growth` | `business-growth.md` | No | "Weekly business report", "which coupon converts best?" |
| `marketing` | `marketing.md` | Drafts only | "5 reels for Matrices this week", "Telegram PYQ posts for Monday" |
| `customer-support` | `customer-support.md` | No | "Draft a reply: paid but chapter locked, order MF123" |

Ask in plain words, e.g. *"Use the marketing agent to write 3 reel scripts for Definite Integration."*

## Guardrails (all agents)

Nothing goes public, gets emailed, or changes money, access or production without the owner's approval.
Student data stays aggregated outside internal reports. No invented claims. See `company.md`.

## Still to connect

| Capability | Needs |
|---|---|
| Analytics + reports from live data | `/api/reports` deployed + `REPORTS_API_TOKEN` set in Vercel and saved as a network secret for `mathflex.in` in this environment |
| Daily/weekly email reports | Gmail connector or an email API key (e.g. Resend) + recipient address |
| Instagram posting | Business/Creator account linked to a Facebook Page, Meta app with `instagram_content_publish` |
| YouTube uploads | Google Cloud OAuth client with YouTube Data API v3 |
| Telegram channel posts | Bot added as admin to the public channel + its chat id |
| Previews of changes | Test database + test Firebase/Cashfree keys |
