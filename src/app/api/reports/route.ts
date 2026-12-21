import { createHash, timingSafeEqual } from "node:crypto";
import { allow, clientIp } from "@/lib/rate-limit";
import { REPORT_DAYS, buildReport, type ReportDays } from "@/lib/reports";

// Read-only aggregate report for the owner's automated daily/weekly reports.
// GET /api/reports?days=1|7|30 with "Authorization: Bearer <REPORTS_API_TOKEN>".
// Off (404) until REPORTS_API_TOKEN is set. Returns totals only, never contact details.
export const dynamic = "force-dynamic";

const digest = (s: string) => createHash("sha256").update(s).digest();
const json = (body: unknown, status = 200) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store", "X-Robots-Tag": "noindex" } });

export async function GET(req: Request) {
  const secret = process.env.REPORTS_API_TOKEN?.trim();
  if (!secret || secret.length < 32) return json({ error: "Not found" }, 404);

  if (!(await allow(`reports:${await clientIp()}`, 30, 3600))) return json({ error: "Too many requests" }, 429);

  const given = (req.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, "").trim();
  if (!given || !timingSafeEqual(digest(given), digest(secret))) return json({ error: "Unauthorized" }, 401);

  const days = Number(new URL(req.url).searchParams.get("days") ?? "7");
  if (!REPORT_DAYS.includes(days as ReportDays)) return json({ error: `days must be one of ${REPORT_DAYS.join(", ")}` }, 400);

  return json(await buildReport(days as ReportDays));
}
