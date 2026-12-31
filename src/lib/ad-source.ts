// Ad tags from the landing URL, for saving with a lead. The site tracker keeps the first page's
// tags for the session (sessionStorage "mf-entry"), so they survive moving around the site.
// Browser only.
export type AdSource = { utmSource?: string; utmMedium?: string; utmCampaign?: string; utmContent?: string; fbclid?: string; landingPath?: string };

export function readAdSource(): AdSource {
  try {
    const q = new URLSearchParams(location.search);
    const entry = JSON.parse(sessionStorage.getItem("mf-entry") ?? "{}") as { source?: string; medium?: string; campaign?: string };
    const pick = (k: string) => q.get(k)?.slice(0, 150) || undefined;
    return {
      utmSource: pick("utm_source") ?? entry.source,
      utmMedium: pick("utm_medium") ?? entry.medium,
      utmCampaign: pick("utm_campaign") ?? entry.campaign,
      utmContent: pick("utm_content"),
      fbclid: q.get("fbclid")?.slice(0, 500) || undefined,
      landingPath: `${location.pathname}${location.search}`.slice(0, 300),
    };
  } catch {
    return {};
  }
}
