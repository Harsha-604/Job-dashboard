import { google } from "googleapis";

export function oauthClient() {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI } = process.env;
  if (!GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET || !GOOGLE_REDIRECT_URI) throw new Error("Gmail connection needs Google OAuth credentials. Add them to .env.local.");
  return new google.auth.OAuth2(GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI);
}

export type EmailPart = { mimeType?: string | null; body?: { data?: string | null }; parts?: EmailPart[] | null };
export function decodeBase64Url(input: string) { return Buffer.from(input.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8"); }
export function decodeEntities(input: string) {
  return input.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (entity, code: string) => {
    const key = code.toLowerCase();
    if (key === "amp") return "&"; if (key === "lt") return "<"; if (key === "gt") return ">"; if (key === "quot") return '"'; if (key === "apos") return "'"; if (key === "nbsp") return " ";
    const n = key.startsWith("#x") ? parseInt(key.slice(2), 16) : parseInt(key.slice(1), 10);
    return Number.isFinite(n) ? String.fromCodePoint(n) : entity;
  });
}
export function htmlToText(html: string) {
  return decodeEntities(html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|svg|head|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ")
    .replace(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, " $2 ($1) ")
    .replace(/<\/(?:p|div|li|tr|h[1-6]|br|section|article|table)>/gi, "\n").replace(/<[^>]+>/g, " "))
    .replace(/[\t\u00a0 ]+/g, " ").replace(/ *\n */g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}
export function extractMimeText(payload?: EmailPart | null) {
  const plain: string[] = []; const html: string[] = [];
  const visit = (part?: EmailPart | null) => {
    if (!part) return;
    if (part.body?.data) { const value = decodeBase64Url(part.body.data); if (part.mimeType === "text/plain") plain.push(value); else if (part.mimeType === "text/html") html.push(value); }
    for (const child of part.parts || []) visit(child);
  };
  visit(payload);
  const p = plain.join("\n").trim(); const h = html.map(htmlToText).join("\n").trim();
  return p.length >= Math.min(80, h.length * 0.45) ? p : [p, h].filter(Boolean).join("\n");
}
const clean = (s: string) => s.replace(/\s+/g, " ").replace(/^[\s:–—-]+|[\s|,.;:–—-]+$/g, "").trim();
const generic = /^(unknown company|employer not shown(?: \(indeed\))?|indeed apply|linkedin|internshala|workable|gmail)$/i;
function indeedCompany(body: string) {
  const hrefs = [...body.matchAll(/\((https?:\/\/[^\s)]+)\)/g)].map(m => m[1]);
  for (const href of hrefs) { const m = href.match(/\/cmp\/([^/?#]+)/i); if (m) return decodeURIComponent(m[1]).replace(/[-_]+/g, " ").replace(/\b\w/g, c => c.toUpperCase()); }
  const lines = body.split(/\n/).map(clean).filter(Boolean);
  const i = lines.findIndex(x => /^application submitted$/i.test(x));
  if (i >= 0) for (const line of lines.slice(i + 1, i + 8)) { const m = line.match(/^(.{2,80}?)\s+[-–—]\s+[^,]{2,50},\s*[A-Z]{2,}$/); if (m && !/indeed/i.test(m[1])) return clean(m[1]); }
  return "";
}
export function extractCompany(from: string, subject: string, body = "", _recipients = "") {
  const combined = `${subject}\n${body}`;
  if (/indeed/i.test(from) || /indeed application:/i.test(subject)) { const c = indeedCompany(body); if (c) return c; }
  const patterns = [ /your application was sent to\s+([^\n|]+)/i, /application (?:was )?sent to\s+([^\n|]+)/i, /thanks for applying to\s+([^\n|]+)/i,
    /thanks for applying at\s+([^\n|]+)/i, /application submitted to\s+([^\n|]+)/i, /(?:employer|company)\s*:\s*([^\n|]+)/i,
    /interview invite from\s+(.+?)\s+for\s+/i, /not selected for .+? at\s+([^\n.]+)/i, /application for .+? at\s+([^\n.]+)/i,
    /(?:your application|application) (?:was )?sent to\s+([^\n|]+)/i ];
  for (const pattern of patterns) { const m = combined.match(pattern); if (m?.[1]) { const v = clean(m[1]); if (v && !/gmail\.com|@/.test(v)) return v.slice(0, 100); } }
  const linkedIn = body.match(/your application was sent to\s+([^\n]+)/i); if (linkedIn) return clean(linkedIn[1]).slice(0, 100);
  const greeting = body.match(/dear\s+([A-Z][\w&.-]{1,50})\s+(?:security|hiring|recruiting) team/i); if (greeting) return greeting[1];
  return "Unknown company";
}
export function extractRole(subject: string, body = "") {
  if (/indeed application:/i.test(subject)) return clean(subject.replace(/^.*indeed application:\s*/i, "")).slice(0, 120);
  const li = body.match(/your application was sent to[^\n]*\n([^\n]+)/i); if (li) return clean(li[1]).slice(0, 120);
  for (const p of [/application for\s+(.+?)\s+(?:position|role|job)\b/i, /(?:position|job title|applied position)\s*:\s*([^\n]+)/i, /application for\s+(.+?)(?:\s+at\s+|[|\n])/i, /(?:role|position)\s*[-:]\s*([^\n]+)/i]) { const m = `${subject}\n${body}`.match(p); if (m?.[1]) return clean(m[1]).slice(0, 120); }
  const sub = subject.match(/application\s*:\s*(.+)$/i); if (sub) return clean(sub[1]).slice(0, 120);
  return "Role to review";
}
export function extractJobUrl(body: string) { return body.match(/https?:\/\/[^\s)<>]+(?:\/jobs?\/[^\s)<>]*)?/i)?.[0]?.replace(/[.,]+$/, "") || ""; }
export function detectApplicationEvent(subject: string, body: string, _from: string, sentByUser = false): "submission" | "reply" | null {
  const t = `${subject}\n${body.slice(0, 5000)}`.toLowerCase();
  if (/job alert|job digest|jobs matching|recommended jobs|similar jobs|job recommendations|daily vacancies|browse jobs|application follow.?up|following up on my application|checking on my application/.test(`${subject} ${body.slice(0,500)}`.toLowerCase())) return null;
  if (/interview|selection|selected for|not selected|rejection|regret to inform|with reference to your application|regarding your application|application update/.test(t)) return "reply";
  if (sentByUser && /i am writing to apply|please find my (?:resume|cv) attached|application for (?:the )?[^\n]{2,100}(?:position|role)|i am interested in the [^\n]{2,100} role/.test(t)) return "submission";
  if (/indeed application:\s*.+/.test(subject) && /application submitted/i.test(body)) return "submission";
  if (/your application was sent to .+/i.test(body) && extractRole(subject, body) !== "Role to review") return "submission";
  if (/thanks for applying to .+/i.test(subject) && /position|role|job title|application details/i.test(body)) return "submission";
  if (/application (?:has been )?submitted successfully|we have received your application for|your application for .{2,120} has been received/i.test(t)) return "submission";
  return null;
}
export function applicationConfidence(subject: string, body: string, company: string, role: string, sentByUser: boolean): "high" | "medium" | "low" {
  const t = `${subject}\n${body}`.toLowerCase();
  if (/job alert|job digest|similar jobs|recommended jobs|job recommendations|follow.?up|checking on my application/.test(t)) return "low";
  const employerEvidence = !generic.test(company) && !/gmail|@/.test(company);
  const roleEvidence = role !== "Role to review" && role.length > 3;
  const explicitProviderEvidence = (/indeed application:/i.test(subject) && /application submitted/i.test(body)) || /your application was sent to .+/i.test(body) || (/thanks for applying to .+/i.test(subject) && /position|role|job title/i.test(body));
  const sentEvidence = sentByUser && /i am writing to apply|please find my (?:resume|cv) attached|application for (?:the )?[^\n]{2,100}(?:position|role)|i am interested in the [^\n]{2,100} role/i.test(t);
  if (employerEvidence && roleEvidence && (explicitProviderEvidence || sentEvidence)) return "high";
  if (employerEvidence && roleEvidence) return "medium";
  return "low";
}
export function classify(subject: string, body: string) {
  const t = `${subject} ${body}`.toLowerCase();
  if (/offer letter|job offer|pleased to offer/.test(t)) return "Offer";
  if (/rejected|not selected|regret to inform|not moving forward/.test(t)) return "Rejected";
  if (/interview|phone screen|assessment invitation|selection round/.test(t)) return "Interview";
  if (/application received|application submitted|thank you for applying/.test(t)) return "Applied";
  return "Review";
}
export function detectPlatform(from: string, subject: string, body: string) {
  const t = `${from} ${subject} ${body.slice(0, 1500)}`.toLowerCase();
  if (/indeed/.test(t)) return "Indeed"; if (/linkedin/.test(t)) return "LinkedIn"; if (/workable/.test(t)) return "Workable"; if (/internshala/.test(t)) return "Internshala"; return "Direct email";
}

export type ReconcileRow = { id: string; company: string; role: string; status: string; mailbox_id: string; email_id: string; email_ids?: string[]; email_date: string; notes?: string; platform?: string; applied_at?: string | null };
export type ProposedMessage = { id: string; threadId?: string; from: string; subject: string; body: string; date: string; sentByUser: boolean };
export function planReconciliation(existing: ReconcileRow[], messages: ProposedMessage[]) {
  const seen = new Set<string>();
  const report: { additions: Array<Record<string,string>>; updates: Array<Record<string,string>>; skipped: Array<Record<string,string>> } = { additions: [], updates: [], skipped: [] };
  for (const message of messages) {
    if (!message.id || seen.has(message.id)) { report.skipped.push({ id: message.id || "", reason: "duplicate message in scan" }); continue; }
    seen.add(message.id);
    const event = detectApplicationEvent(message.subject, message.body, message.from, message.sentByUser);
    const company = extractCompany(message.from, message.subject, message.body);
    const role = extractRole(message.subject, message.body);
    const known = existing.find(app => app.email_id === message.id || app.email_ids?.includes(message.id));
    const tracked = existing.find(app => message.threadId && app.mailbox_id && app.email_id && (app as ReconcileRow & {thread_id?:string;thread_ids?:string[]}).thread_id === message.threadId);
    if (known) { report.skipped.push({ id: message.id, reason: "already linked to an application" }); continue; }
    if (tracked || event === "reply") { report.updates.push({ id: message.id, application: tracked?.id || "unmatched", status: classify(message.subject, message.body), reason: tracked ? "same Gmail thread" : "reply cannot create an application" }); continue; }
    if (event !== "submission") { report.skipped.push({ id: message.id, reason: "no explicit submission evidence" }); continue; }
    const confidence = applicationConfidence(message.subject, message.body, company, role, message.sentByUser);
    if (!message.sentByUser || confidence !== "high" || company === "Unknown company" || role === "Role to review") { report.skipped.push({ id: message.id, reason: "submission evidence, employer, role, or sent-source confidence is insufficient" }); continue; }
    const normalized = (v:string) => v.toLowerCase().replace(/[^a-z0-9]+/g," ").trim();
    const dupe = existing.find(app => normalized(app.company) === normalized(company) && normalized(app.role) === normalized(role));
    if (dupe) { report.updates.push({ id: message.id, application: dupe.id, reason: "matching company and role; link as duplicate evidence" }); continue; }
    report.additions.push({ id: message.id, company, role, status: "Applied", platform: detectPlatform(message.from,message.subject,message.body), date: message.date, reason: "sent message with explicit application evidence and extracted company and role" });
  }
  return report;
}
