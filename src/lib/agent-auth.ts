import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";

// Machine access for the owner's Claude agents (reports, social drafts).
// One shared secret, AGENT_API_TOKEN (32+ chars), sent as "Authorization: Bearer <token>".
// It can read aggregate reports and add social posts as DRAFTS; it can never publish, change
// money or access, or read personal data.
const digest = (s: string) => createHash("sha256").update(s).digest();

export const agentApiEnabled = () => (process.env.AGENT_API_TOKEN?.trim().length ?? 0) >= 32;

export function bearer(req: Request) {
  return (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
}

export function sameSecret(given: string, secret: string | undefined) {
  const s = secret?.trim();
  return !!given && !!s && timingSafeEqual(digest(given), digest(s));
}

export const isAgentRequest = (req: Request) => agentApiEnabled() && sameSecret(bearer(req), process.env.AGENT_API_TOKEN);
