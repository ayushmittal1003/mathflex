import { requireStaff } from "@/lib/auth";
import { db } from "@/lib/db";
import { blobEnabled } from "@/lib/storage";
import { PLATFORM_LABEL, instagramConfigured, youtubeConfigured, youtubeRedirectUri } from "@/lib/social";
import { Badge, Card, PageHeader, SubmitButton } from "@/components/admin/ui";
import { SocialComposer } from "@/components/admin/SocialComposer";
import type { SocialPostStatus } from "@/generated/prisma/enums";
import { approveSocialPost, cancelSocialPost, checkInstagram, deleteSocialPost, disconnectSocial } from "./actions";

export const metadata = { title: "Social media" };
// Publishing a video happens inside these server actions: give them time to upload.
export const maxDuration = 300;

const TONE: Record<SocialPostStatus, "gold" | "brand" | "ok" | "bad" | "muted"> = { DRAFT: "gold", SCHEDULED: "brand", PUBLISHING: "brand", PUBLISHED: "ok", FAILED: "bad", CANCELLED: "muted" };
const STATUS: Record<SocialPostStatus, string> = { DRAFT: "Waiting for approval", SCHEDULED: "Scheduled", PUBLISHING: "Publishing…", PUBLISHED: "Published", FAILED: "Failed", CANCELLED: "Cancelled" };
const when = (d: Date) => d.toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
// Default for the schedule picker: today 8 pm India time (tomorrow if that has passed).
function nextEvening() {
  const ist = new Date(Date.now() + 330 * 60_000);
  const d = new Date(Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 20, 0));
  if (d.getTime() <= ist.getTime()) d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 16);
}

// Upload reels, approve drafts (including the ones the marketing agent prepares) and post them
// to YouTube and Instagram, now or at a set time.
export default async function SocialPage({ searchParams }: { searchParams: Promise<{ msg?: string; yt?: string }> }) {
  await requireStaff("social");
  const { msg, yt } = await searchParams;
  const [accounts, posts] = await Promise.all([db.socialAccount.findMany(), db.socialPost.findMany({ orderBy: [{ createdAt: "desc" }], take: 100 })]);
  const youtube = accounts.find((a) => a.platform === "YOUTUBE");
  const instagram = accounts.find((a) => a.platform === "INSTAGRAM");
  const banner = msg ?? (yt ? (yt.startsWith("ok:") ? `ok:YouTube connected: ${yt.slice(3)}` : yt) : undefined);
  const drafts = posts.filter((p) => p.status === "DRAFT").length;
  const scheduleDefault = nextEvening();

  return (
    <div className="max-w-5xl space-y-6">
      <PageHeader title="Social media" subtitle="Post reels to YouTube and Instagram. Nothing goes out until someone here presses Publish or Schedule." />
      {banner && (
        <p role={banner.startsWith("error:") ? "alert" : undefined} className={`rounded-xl p-3 text-sm font-semibold ${banner.startsWith("error:") ? "bg-bad/10 text-bad" : "bg-ok/10 text-ok"}`}>
          {banner.replace(/^(ok|error):/, "")}
        </p>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <Card title="YouTube" action={youtube ? <Badge tone="ok">Connected</Badge> : <Badge>Not connected</Badge>}>
          {youtube ? (
            <p className="text-sm"><b>{youtube.name}</b> {youtube.handle && <span className="text-muted">{youtube.handle}</span>}<span className="block text-xs text-muted">Channel {youtube.externalId} · since {when(youtube.connectedAt)}</span></p>
          ) : youtubeConfigured() ? (
            <p className="text-sm text-muted">Sign in with the Google account that owns the MathFlex channel and allow uploads.</p>
          ) : (
            <p className="text-sm text-muted">Set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET in Vercel first.</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {youtubeConfigured() && <a href="/api/social/youtube/connect" className="btn btn-primary !py-2 text-sm">{youtube ? "Reconnect" : "Connect YouTube"}</a>}
            {youtube && <form action={disconnectSocial}><input type="hidden" name="platform" value="YOUTUBE" /><SubmitButton danger>Disconnect</SubmitButton></form>}
          </div>
          {!youtube && youtubeConfigured() && <p className="mt-3 text-xs text-muted">In Google Cloud: enable <b>YouTube Data API v3</b> and add <code className="break-all">{youtubeRedirectUri()}</code> as a redirect URI on the OAuth client.</p>}
        </Card>

        <Card title="Instagram" action={instagram ? <Badge tone="ok">Connected</Badge> : <Badge>Not connected</Badge>}>
          {instagram ? (
            <p className="text-sm"><b>{instagram.handle ?? instagram.name}</b><span className="block text-xs text-muted">Account {instagram.externalId} · checked {when(instagram.connectedAt)}</span></p>
          ) : instagramConfigured() ? (
            <p className="text-sm text-muted">@mathflex.in must be a Business or Creator account linked to your Facebook Page. Then press Check.</p>
          ) : (
            <p className="text-sm text-muted">Set META_PAGE_TOKEN in Vercel first (with instagram_content_publish permission).</p>
          )}
          <div className="mt-3 flex flex-wrap gap-2">
            {instagramConfigured() && <form action={checkInstagram}><SubmitButton>{instagram ? "Check again" : "Check Instagram"}</SubmitButton></form>}
            {instagram && <form action={disconnectSocial}><input type="hidden" name="platform" value="INSTAGRAM" /><SubmitButton danger>Disconnect</SubmitButton></form>}
          </div>
        </Card>
      </div>

      <Card title="New post">
        <SocialComposer direct={blobEnabled()} youtube={!!youtube} instagram={!!instagram} />
      </Card>

      <Card title={`Posts${drafts ? ` · ${drafts} waiting for approval` : ""}`}>
        {!posts.length ? (
          <p className="py-4 text-sm text-muted">No posts yet. Upload a reel above, or ask the marketing agent to prepare some.</p>
        ) : (
          <ul className="divide-y divide-border">
            {posts.map((p) => (
              <li key={p.id} className="grid gap-4 py-4 md:grid-cols-[160px_1fr]">
                <video src={`/api/social/media/${p.id}`} controls preload="metadata" className="aspect-[9/16] w-40 rounded-lg bg-black object-contain" />
                <div className="min-w-0 space-y-2 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="brand">{PLATFORM_LABEL[p.platform]}</Badge>
                    <Badge tone={TONE[p.status]}>{STATUS[p.status]}</Badge>
                    {p.source === "agent" && <Badge tone="gold">From Claude</Badge>}
                    <span className="text-xs text-muted">Added {when(p.createdAt)}{p.scheduledAt && p.status === "SCHEDULED" ? ` · goes out ${when(p.scheduledAt)}` : ""}{p.publishedAt ? ` · published ${when(p.publishedAt)}` : ""}</span>
                  </div>
                  {p.title && <p className="font-bold">{p.title}</p>}
                  {p.caption && <p className="line-clamp-4 whitespace-pre-line text-muted">{p.caption}</p>}
                  {p.platform === "YOUTUBE" && <p className="text-xs text-muted">Visibility: {p.privacy}</p>}
                  {p.note && <p className="rounded-lg bg-surface-2 p-2 text-xs"><b>Note:</b> {p.note}</p>}
                  {p.error && <p className={`text-xs font-semibold ${p.status === "FAILED" ? "text-bad" : "text-gold"}`}>{p.error}</p>}
                  {p.externalUrl && <a href={p.externalUrl} target="_blank" rel="noreferrer" className="text-sm font-semibold text-brand">View on {PLATFORM_LABEL[p.platform]} ↗</a>}

                  {["DRAFT", "FAILED", "CANCELLED", "SCHEDULED"].includes(p.status) && (
                    <div className="flex flex-wrap items-end gap-2 pt-1">
                      <form action={approveSocialPost}>
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="when" value="now" />
                        <SubmitButton>{p.status === "FAILED" ? "Retry now" : "Publish now"}</SubmitButton>
                      </form>
                      <form action={approveSocialPost} className="flex items-end gap-2">
                        <input type="hidden" name="id" value={p.id} />
                        <input type="hidden" name="when" value="schedule" />
                        <label className="text-xs"><span className="block text-muted">India time</span>
                          <input type="datetime-local" name="scheduledAt" defaultValue={p.scheduledAt && p.status === "SCHEDULED" ? new Date(p.scheduledAt.getTime() + 330 * 60_000).toISOString().slice(0, 16) : scheduleDefault} className="input !py-1.5 text-sm" required />
                        </label>
                        <SubmitButton>{p.status === "SCHEDULED" ? "Reschedule" : "Schedule"}</SubmitButton>
                      </form>
                      {p.status !== "CANCELLED" && <form action={cancelSocialPost}><input type="hidden" name="id" value={p.id} /><SubmitButton danger>Cancel</SubmitButton></form>}
                      <form action={deleteSocialPost}><input type="hidden" name="id" value={p.id} /><SubmitButton danger>Delete</SubmitButton></form>
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>
      <p className="text-xs text-muted">Scheduled posts are sent by <code>/api/social/run</code>, which needs to be called every 5–15 minutes (Vercel Cron or the owner&apos;s scheduled task).</p>
    </div>
  );
}
