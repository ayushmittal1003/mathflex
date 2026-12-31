"use server";
import { after } from "next/server";
import { z } from "zod";
import { db } from "@/lib/db";
import { allow, clientIp } from "@/lib/rate-limit";
import { alertNewLead } from "@/lib/lead-alerts";
import { siteUrl } from "@/lib/app-url";

const Input = z.object({
  phone: z.string().regex(/^[6-9]\d{9}$/),
  source: z.object({
    utmSource: z.string().max(150).optional(),
    utmMedium: z.string().max(150).optional(),
    utmCampaign: z.string().max(150).optional(),
    utmContent: z.string().max(150).optional(),
    fbclid: z.string().max(500).optional(),
    landingPath: z.string().max(300).optional(),
  }).default({}),
});

// Someone new typed their number and asked for a login OTP. Many never type the code in (the SMS is
// late, or they get distracted), so the number is kept as a lead for the team to call. People who
// already have an account are skipped; finishing sign-up links the lead to the new account.
export async function noteOtpRequest(input: unknown) {
  const parsed = Input.safeParse(input);
  if (!parsed.success) return;
  if (!(await allow(`otp-lead:ip:${await clientIp()}`, 10, 3600))) return;
  const { phone: digits, source } = parsed.data;
  const phone = `+91${digits}`;
  const known = await db.user.findFirst({ where: { OR: [{ verifiedPhone: phone }, { phone: digits }, { phone }] }, select: { id: true } });
  if (known) return;
  const recent = await db.lead.findFirst({ where: { phone, createdAt: { gt: new Date(Date.now() - 86_400_000) } }, select: { id: true } });
  if (recent) return;
  const lead = await db.lead.create({
    data: { name: "New sign-up (OTP)", phone, email: "", classLevel: "", goal: "", channel: "otp", message: "Asked for a login OTP on the website.", ...source },
  });
  const base = await siteUrl();
  after(() => alertNewLead(lead, base));
  console.info(`[otp-lead] lead ${lead.id} from ${source.utmSource ?? "direct"}`);
}
