import { getSettings, DEFAULT_SETTINGS } from "@/lib/settings";
import { getMentorPrivate } from "@/lib/mentor-private";
import { requireStaff } from "@/lib/auth";
import { cashfreeConfigured, cashfreeMode } from "@/lib/cashfree";
import { Card, Field, PageHeader, Toggle, SubmitButton } from "@/components/admin/ui";
import { VideoField } from "@/components/admin/VideoField";
import { bunnyConfigured } from "@/lib/video";
import { saveSettings } from "../actions";

export const metadata = { title: "Settings" };

const FEATURE_LABELS: Record<keyof typeof DEFAULT_SETTINGS.features, [string, string]> = {
  chatbot: ["MathMate chatbot", "Bottom-right assistant on every page"],
  leaderboard: ["Leaderboard", "Weekly / monthly / all-time rankings"],
  mentorshipUpsell: ["Mentorship upsell", "Offer the 1:1 call at checkout and on home"],
  coupons: ["Coupon codes", "Coupon field at checkout"],
  referAndEarn: ["Refer & Earn", "Referral section in the menu and profile"],
  prepVideo: ["How to prepare video", "Pops up the first time a student opens a chapter they bought. Upload each chapter's video in Admin → Chapters first"],
  celebrationSound: ["Celebration sounds", "Chimes on correct answers and unlocks"],
  sequentialUnlock: ["Sequential part unlock", "Part 2 opens only after Part 1 video + practice"],
  freePreviews: ["Free previews", "Parts marked as free preview are watchable without buying"],
  marquee: ["Running ticker", "Promo strip above the navbar"],
  signupOpen: ["New sign-ups", "Turn off to pause registrations"],
  practice: ["Practice question bank", "Chapter-wise Q bank with accuracy & marks analytics"],
  performance: ["Performance analytics", "My Performance page: activity heatmap, chapter mastery, JEE readiness, speed and study-habit charts"],
  quests: ["Daily goal & weekly quests", "A daily question goal and weekly quests that pay XP when claimed"],
};

const SITE_VIDEOS: { key: keyof typeof DEFAULT_SETTINGS.siteVideos; title: string; hint: string }[] = [
  { key: "mentor", title: "Mentor video", hint: "“Your mentor” section on the home and About pages, and the welcome screen after payment" },
  { key: "call", title: "Book a call video", hint: "“What happens on the call” on the Book a call page" },
];

const MARKING_LABELS: Record<keyof typeof DEFAULT_SETTINGS.marking, [string, string]> = {
  correct: ["Correct answer", "JEE: +4"],
  wrong: ["Wrong (single / numerical)", "JEE Main: −1"],
  multiWrong: ["Wrong (multi-correct)", "JEE Advanced: −2 if any wrong option is picked"],
  multiPartial: ["Partial (multi-correct)", "JEE Advanced: +1 per correct option, none wrong"],
};

const XP_LABELS: Record<keyof typeof DEFAULT_SETTINGS.xp, string> = {
  perCorrect: "Correct answer (default)",
  perPartVideo: "Finishing a video (default)",
  perPracticeSet: "Finishing a practice set",
  perChapter: "Completing a chapter",
  dailyStreakBonus: "Daily streak bonus",
};

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ saved?: string; error?: string }> }) {
  await requireStaff("settings");
  const [s, { saved, error }, mentor] = await Promise.all([getSettings(), searchParams, getMentorPrivate()]);
  return (
    <form action={saveSettings} className="max-w-4xl space-y-6">
      <PageHeader title="Settings & features" subtitle="Switch features on and off and change prices — live instantly, no deploy needed." action={<SubmitButton>Save all</SubmitButton>} />
      {saved && <p className="rounded-xl bg-ok/10 p-3 text-sm font-semibold text-ok">Saved. Changes are live.</p>}

      <Card title="Features">
        <div className="grid gap-1 sm:grid-cols-2">
          {(Object.keys(FEATURE_LABELS) as (keyof typeof FEATURE_LABELS)[]).map((k) => (
            <Toggle key={k} name={`features.${k}`} label={FEATURE_LABELS[k][0]} hint={FEATURE_LABELS[k][1]} defaultChecked={s.features[k]} />
          ))}
        </div>
      </Card>

      {error && <p role="alert" className="rounded-xl bg-bad/10 p-3 text-sm font-semibold text-bad">Other settings were saved, but a thumbnail wasn&apos;t: use a PNG, JPG or WebP image under 4 MB.</p>}

      <Card title="Site videos" action={<span className="text-xs text-muted">Play on hover, muted until the visitor clicks</span>}>
        <div className="grid gap-6 lg:grid-cols-2">
          {SITE_VIDEOS.map((v) => (
            <div key={v.key} className="space-y-3">
              <div>
                <p className="text-sm font-semibold">{v.title}</p>
                <p className="text-xs text-muted">{v.hint}</p>
              </div>
              <VideoField bunnyOnly defaultProvider="BUNNY" defaultRef={s.siteVideos[v.key].videoId} bunnyReady={bunnyConfigured()} title={v.title} prefix={`siteVideos.${v.key}.`} />
              <Field label="Thumbnail" hint="16:9 works best. Without one, Bunny's auto-generated frame is used.">
                {s.siteVideos[v.key].poster && (
                  // eslint-disable-next-line @next/next/no-img-element -- admin preview of an uploaded thumbnail
                  <img src={s.siteVideos[v.key].poster} alt="" className="mb-2 aspect-video w-48 rounded-lg border border-border object-cover" />
                )}
                <input name={`siteVideos.${v.key}.posterFile`} type="file" accept="image/png,image/jpeg,image/webp" className="input" />
              </Field>
              {s.siteVideos[v.key].poster && <label className="flex items-center gap-2 text-sm"><input type="checkbox" name={`siteVideos.${v.key}.removePoster`} /> Remove this thumbnail</label>}
            </div>
          ))}
        </div>
      </Card>

      <Card title="Payments">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="text-sm">
            <p className="font-semibold">Payment gateway</p>
            <p className="mt-1 flex items-center gap-2">
              <span className={`size-2.5 rounded-full ${cashfreeConfigured() ? (cashfreeMode() === "production" ? "bg-ok" : "bg-gold") : "bg-bad"}`} />
              {cashfreeConfigured() ? `Cashfree · ${cashfreeMode() === "production" ? "live (real money)" : "sandbox (test money)"}` : "Cashfree not connected"}
            </p>
            <p className="mt-1 text-xs text-muted">Set by the server environment: CASHFREE_APP_ID, CASHFREE_SECRET_KEY and CASHFREE_ENV (sandbox or production). Redeploy after changing them.</p>
          </div>
          <Field label="GST on top (%)" hint="0 if your prices already include tax"><input name="gstPercent" type="number" step="0.01" defaultValue={s.gstPercent} className="input" /></Field>
        </div>
      </Card>

      <Card title="Mentorship upsell">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Price (₹)"><input name="mentorshipPrice" type="number" defaultValue={s.mentorshipPrice} className="input" /></Field>
          <Field label="Mentor name"><input name="mentorName" defaultValue={s.mentorName} className="input" /></Field>
          <Field label="Title"><input name="mentorshipTitle" defaultValue={s.mentorshipTitle} className="input" /></Field>
          <Field label="Pitch" className="sm:col-span-3"><input name="mentorshipBlurb" defaultValue={s.mentorshipBlurb} className="input" /></Field>
          <Field label="Calendly link for paid calls" hint="Students see it only after paying. e.g. https://calendly.com/karan/1-1-call" className="sm:col-span-2"><input name="calendlyUrl" defaultValue={s.calendlyUrl} placeholder="https://calendly.com/…" className="input" /></Field>
          <Field label="Mentor's WhatsApp (team only)" hint="Never shown to students. With country code."><input name="mentorWhatsapp" defaultValue={mentor.whatsapp} className="input" /></Field>
        </div>
      </Card>

      <Card title="XP rules">
        <div className="grid gap-4 sm:grid-cols-3">
          {(Object.keys(XP_LABELS) as (keyof typeof XP_LABELS)[]).map((k) => (
            <Field key={k} label={XP_LABELS[k]}><input name={`xp.${k}`} type="number" min={0} defaultValue={s.xp[k]} className="input" /></Field>
          ))}
        </div>
      </Card>

      <Card title="JEE marking scheme" action={<span className="text-xs text-muted">Used to score practice and show marks</span>}>
        <div className="grid gap-4 sm:grid-cols-4">
          {(Object.keys(MARKING_LABELS) as (keyof typeof MARKING_LABELS)[]).map((k) => (
            <Field key={k} label={MARKING_LABELS[k][0]} hint={MARKING_LABELS[k][1]}><input name={`marking.${k}`} type="number" step="0.25" defaultValue={s.marking[k]} className="input" /></Field>
          ))}
        </div>
      </Card>

      <Card title="Brand & contact">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Site name"><input name="siteName" defaultValue={s.siteName} className="input" /></Field>
          <Field label="Tagline"><input name="tagline" defaultValue={s.tagline} className="input" /></Field>
          <Field label="Support email"><input name="supportEmail" type="email" defaultValue={s.supportEmail} className="input" /></Field>
          <Field label="WhatsApp number" hint="With country code, e.g. 917888558921"><input name="whatsappNumber" defaultValue={s.whatsappNumber} className="input" /></Field>
        </div>
      </Card>

      <div id="chatbot">
        <Card title="MathMate chatbot">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Bot name"><input name="chatbot.name" defaultValue={s.chatbot.name} className="input" /></Field>
            <Field label="Claude model" hint="Default claude-sonnet-5-5"><input name="chatbot.model" defaultValue={s.chatbot.model} className="input font-mono" /></Field>
            <Field label="Greeting" className="sm:col-span-2"><input name="chatbot.greeting" defaultValue={s.chatbot.greeting} className="input" /></Field>
          </div>
        </Card>
      </div>
      <SubmitButton>Save all</SubmitButton>
    </form>
  );
}
