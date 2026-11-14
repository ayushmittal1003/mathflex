import "server-only";
import { db } from "./db";
import { siteUrl } from "./app-url";
import { alertNewLead } from "./lead-alerts";

// Reads one Instant Form lead from Meta and saves it as a lead (Admin → Leads). Used by the
// webhook at /api/meta/leads. Never throws.
const GRAPH = `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v24.0"}`;
type MetaLead = { id: string; created_time?: string; field_data?: { name: string; values?: string[] }[]; ad_name?: string; adset_name?: string; campaign_name?: string; form_id?: string; platform?: string };

const field = (l: MetaLead, ...names: string[]) => {
  for (const n of names) {
    const v = l.field_data?.find((f) => f.name.toLowerCase() === n)?.values?.[0]?.trim();
    if (v) return v;
  }
  return "";
};

// "+91 98765 43210", "919876543210", "09876543210" → "+919876543210"; anything else keeps its digits.
const phoneOf = (raw: string) => {
  const d = raw.replace(/\D/g, "").replace(/^0+/, "");
  if (/^[6-9]\d{9}$/.test(d)) return `+91${d}`;
  if (/^91[6-9]\d{9}$/.test(d)) return `+${d}`;
  return d ? `+${d}` : "";
};

// A tap-to-answer class question, if the form has one ("Class 11", "12th", "Dropper"...).
const classOf = (l: MetaLead) => {
  const q = l.field_data?.find((f) => /class|grade|standard/i.test(f.name))?.values?.[0] ?? "";
  if (/drop|repeat/i.test(q)) return "DROPPER";
  if (/12/.test(q)) return "12";
  if (/11/.test(q)) return "11";
  return "";
};

const LEAD_FIELDS = "id,created_time,field_data,ad_name,adset_name,campaign_name,form_id,platform";
const PLACEHOLDER = "Instagram lead (details not loaded)";

// Saves (or completes) one lead. Returns true when something new reached Admin → Leads.
async function storeMetaLead(l: MetaLead, alert: boolean) {
  const existing = await db.lead.findUnique({ where: { externalId: l.id }, select: { id: true, phone: true } });
  if (existing?.phone) return false;
  const name = field(l, "full_name") || [field(l, "first_name"), field(l, "last_name")].filter(Boolean).join(" ") || "Instagram lead";
  const platform = l.platform === "ig" ? "ig" : l.platform === "fb" ? "fb" : l.platform || "meta";
  const data = {
    name: name.slice(0, 80),
    phone: phoneOf(field(l, "phone_number", "phone")),
    email: field(l, "email").toLowerCase().slice(0, 254),
    classLevel: classOf(l),
    goal: "",
    channel: "meta_form",
    externalId: l.id,
    utmSource: platform,
    utmMedium: "lead_form",
    utmCampaign: l.campaign_name?.slice(0, 150) ?? null,
    utmContent: l.ad_name?.slice(0, 150) ?? null,
    landingPath: `Instant Form ${l.form_id ?? ""}`.trim(),
    message: "",
    ...(l.created_time ? { createdAt: new Date(l.created_time) } : {}),
  };
  const lead = existing ? await db.lead.update({ where: { id: existing.id }, data }) : await db.lead.create({ data });
  console.info(`[meta-leads] saved ${l.id} as lead ${lead.id} (${platform})`);
  if (alert) await alertNewLead(lead, await siteUrl());
  return true;
}

// From the webhook: Meta sends only the lead's id, so its answers are read with META_PAGE_TOKEN.
// If Meta refuses (expired or blocked token), the lead is still saved with its id and an alert goes
// out, so nothing disappears; "Fetch missed leads" fills in the details once the token works again.
export async function saveMetaLead(leadgenId: string) {
  try {
    const res = await fetch(`${GRAPH}/${leadgenId}?fields=${LEAD_FIELDS}&access_token=${encodeURIComponent(process.env.META_PAGE_TOKEN!)}`, { signal: AbortSignal.timeout(8000) });
    if (res.ok) {
      await storeMetaLead((await res.json()) as MetaLead, true);
      return;
    }
    const why = ((await res.json().catch(() => ({}))) as { error?: { message?: string } }).error?.message ?? `HTTP ${res.status}`;
    console.error(`[meta-leads] ${leadgenId}: couldn't read details: ${why}`);
    if (await db.lead.findUnique({ where: { externalId: leadgenId }, select: { id: true } })) return;
    const lead = await db.lead.create({
      data: { name: PLACEHOLDER, phone: "", email: "", classLevel: "", goal: "", channel: "meta_form", externalId: leadgenId, utmSource: "ig", utmMedium: "lead_form", message: `Meta refused to share the details (${why.slice(0, 200)}). Find lead ${leadgenId} in Meta Business Suite → Leads Center, or press "Fetch missed leads" once the token is fixed.` },
    });
    await alertNewLead(lead, await siteUrl());
  } catch (e) {
    // A duplicate externalId (two webhook calls at once) lands here too, harmlessly.
    console.error(`[meta-leads] ${leadgenId} not saved:`, (e as Error).message);
  }
}

// ---- Linking the Facebook Page to the app (Admin → Leads → Connect Facebook Page) ----
// Meta only sends a Page's leads to apps that the Page has "subscribed". The system-user token
// lists the Pages it manages (with each Page's own token); each Page then subscribes the app to
// the leadgen field. Safe to run again: it just re-confirms the link.
export type PageLink = { id: string; name: string; linked: boolean; error?: string };

async function graph<T>(path: string, init?: RequestInit): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
  try {
    const res = await fetch(`${GRAPH}${path}`, { ...init, signal: AbortSignal.timeout(10000) });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) {
      const e = (json as { error?: { message?: string; code?: number; error_subcode?: number } }).error;
      return { ok: false, error: e?.message ? `${e.message}${e.code ? ` (code ${e.code}${e.error_subcode ? `/${e.error_subcode}` : ""})` : ""}` : `HTTP ${res.status}` };
    }
    return { ok: true, data: json as T };
  } catch (e) {
    return { ok: false, error: (e as Error).message };
  }
}

export async function metaPageLinks(subscribe: boolean): Promise<{ pages: PageLink[]; error?: string }> {
  const token = process.env.META_PAGE_TOKEN;
  if (!token) return { pages: [], error: "META_PAGE_TOKEN isn't set in Vercel." };
  const list = await graph<{ data: { id: string; name: string; access_token?: string }[] }>(`/me/accounts?fields=id,name,access_token&limit=50&access_token=${encodeURIComponent(token)}`);
  if (!list.ok) return { pages: [], error: list.error };
  const pages: PageLink[] = [];
  for (const p of list.data.data) {
    const pageToken = p.access_token ?? token;
    if (subscribe) {
      const sub = await graph<{ success?: boolean }>(`/${p.id}/subscribed_apps?subscribed_fields=leadgen&access_token=${encodeURIComponent(pageToken)}`, { method: "POST" });
      if (!sub.ok) { pages.push({ id: p.id, name: p.name, linked: false, error: sub.error }); continue; }
    }
    const subs = await graph<{ data: { subscribed_fields?: string[] }[] }>(`/${p.id}/subscribed_apps?access_token=${encodeURIComponent(pageToken)}`);
    pages.push({ id: p.id, name: p.name, linked: subs.ok && subs.data.data.some((a) => a.subscribed_fields?.includes("leadgen")), error: subs.ok ? undefined : subs.error });
  }
  if (!pages.length) return { pages, error: "The token can't see any Facebook Page. In Business settings → System users, assign the Mathflex Page to the system user and generate the token again." };
  return { pages };
}

// ---- Fetch missed leads (Admin → Leads) ----
// Reads every Instant Form on the Page(s) and saves the leads of the last 90 days that aren't here
// yet (Meta keeps leads for 90 days). Works with a system-user token (lists its Pages) or a Page token.
export async function syncMetaLeads(): Promise<{ added: number; seen: number; error?: string }> {
  const token = process.env.META_PAGE_TOKEN;
  if (!token) return { added: 0, seen: 0, error: "META_PAGE_TOKEN isn't set in Vercel." };
  let pages: { id: string; token: string }[] = [];
  const list = await graph<{ data: { id: string; access_token?: string }[] }>(`/me/accounts?fields=id,access_token&limit=50&access_token=${encodeURIComponent(token)}`);
  if (list.ok && list.data.data.length) pages = list.data.data.map((p) => ({ id: p.id, token: p.access_token ?? token }));
  else {
    const me = await graph<{ id: string }>(`/me?fields=id&access_token=${encodeURIComponent(token)}`);
    if (!me.ok) return { added: 0, seen: 0, error: me.error };
    pages = [{ id: me.data.id, token }];
  }
  let added = 0, seen = 0;
  const since = Math.floor(Date.now() / 1000) - 90 * 86_400;
  for (const page of pages) {
    const forms = await graph<{ data: { id: string }[] }>(`/${page.id}/leadgen_forms?fields=id&limit=100&access_token=${encodeURIComponent(page.token)}`);
    if (!forms.ok) return { added, seen, error: forms.error };
    for (const form of forms.data.data) {
      let next: string | undefined = `/${form.id}/leads?fields=${LEAD_FIELDS}&limit=100&filtering=${encodeURIComponent(JSON.stringify([{ field: "time_created", operator: "GREATER_THAN", value: since }]))}&access_token=${encodeURIComponent(page.token)}`;
      while (next) {
        const r: Awaited<ReturnType<typeof graph<{ data: MetaLead[]; paging?: { next?: string } }>>> = await graph(next);
        if (!r.ok) return { added, seen, error: r.error };
        for (const l of r.data.data) {
          seen++;
          if (await storeMetaLead(l, false).catch(() => false)) added++;
        }
        next = r.data.paging?.next?.replace(GRAPH, "");
      }
    }
  }
  return { added, seen };
}

// ---- What Meta says about META_PAGE_TOKEN (shown in Admin → Leads when a call fails) ----
// Uses the app's own credentials (app id + META_APP_SECRET), so it works even when the token itself is refused.
export async function describeMetaToken(): Promise<string> {
  const token = process.env.META_PAGE_TOKEN, secret = process.env.META_APP_SECRET;
  if (!token || !secret) return "META_PAGE_TOKEN or META_APP_SECRET isn't set.";
  const appId = process.env.META_APP_ID || "1176709304785415";
  type Debug = { data: { is_valid?: boolean; app_id?: string; type?: string; issued_at?: number; expires_at?: number; scopes?: string[]; error?: { message?: string } } };
  const r = await graph<Debug>(`/debug_token?input_token=${encodeURIComponent(token)}&access_token=${encodeURIComponent(`${appId}|${secret}`)}`);
  if (!r.ok) return `Meta wouldn't check the token: ${r.error}`;
  const d = r.data.data;
  const day = (t?: number) => (t ? new Date(t * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "never");
  return [
    `Token in use: ${d.is_valid ? "valid" : "NOT valid"}`,
    d.type && `type ${d.type}`,
    `made ${day(d.issued_at)}`,
    `expires ${d.expires_at ? day(d.expires_at) : "never"}`,
    d.app_id && d.app_id !== appId && `belongs to another app (${d.app_id})`,
    `permissions: ${d.scopes?.join(", ") || "none"}`,
    d.error?.message && `problem: ${d.error.message}`,
  ].filter(Boolean).join(" · ");
}
