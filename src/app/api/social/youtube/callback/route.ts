import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { audit } from "@/lib/audit";
import { sameSecret } from "@/lib/agent-auth";
import { can } from "@/lib/permissions";
import { YT_STATE_COOKIE, connectYouTube } from "@/lib/social";

const base = () => process.env.APP_URL ?? "http://localhost:3000";
const back = (msg: string) => NextResponse.redirect(new URL(`/admin/social?yt=${encodeURIComponent(msg)}`, base()), 303);

// Google sends the admin back here with a one-time code: save the channel and its refresh token.
export async function GET(req: Request) {
  const url = new URL(req.url);
  const jar = await cookies();
  const saved = jar.get(YT_STATE_COOKIE)?.value ?? "";
  jar.delete({ name: YT_STATE_COOKIE, path: "/api/social/youtube" });

  const user = await getCurrentUser();
  if (!user || !can(user.role, "social")) return NextResponse.redirect(new URL("/admin/no-access?need=social", base()), 303);
  if (url.searchParams.get("error")) return back("error:Google sign-in was cancelled.");
  const code = url.searchParams.get("code");
  if (!code || !sameSecret(url.searchParams.get("state") ?? "", saved)) return back("error:The sign-in link expired. Try again.");

  try {
    const acc = await connectYouTube(code, user.id);
    await audit(user, "social.connect", `Connected YouTube channel ${acc.name} (${acc.externalId})`, { entity: "social", id: acc.externalId });
    return back(`ok:${acc.name}`);
  } catch (e) {
    return back(`error:${(e as Error).message}`);
  }
}
