import { randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { YT_STATE_COOKIE, youtubeAuthUrl, youtubeConfigured } from "@/lib/social";

const base = () => process.env.APP_URL ?? "http://localhost:3000";

// Admin → Social media → Connect YouTube: send the admin to Google to allow uploads to the channel.
export async function GET() {
  const user = await getCurrentUser();
  if (!can(user?.role, "social")) return NextResponse.redirect(new URL("/admin/no-access?need=social", base()), 303);
  if (!youtubeConfigured()) return NextResponse.redirect(new URL("/admin/social?yt=error:GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET aren't set", base()), 303);
  const state = randomBytes(24).toString("base64url");
  (await cookies()).set(YT_STATE_COOKIE, state, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/api/social/youtube", maxAge: 600 });
  return NextResponse.redirect(youtubeAuthUrl(state), 303);
}
