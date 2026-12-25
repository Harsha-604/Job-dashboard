import { NextRequest, NextResponse } from "next/server";
import { readStore, writeStore } from "@/lib/db";
import { applicationConfidence, classify, detectApplicationEvent, extractCompany, extractRole, oauthClient } from "@/lib/gmail";
import { google } from "googleapis";
import { randomUUID } from "node:crypto";
import { decryptToken, encryptToken, requireAuth } from "@/lib/security";

export const runtime = "nodejs";
let syncInProgress = false;

function decode(value?: string | null) {
  if (!value) return "";
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64").toString("utf8");
}
function findText(payload: any): string {
  if (payload?.mimeType === "text/plain" && payload.body?.data) return decode(payload.body.data);
  for (const part of payload?.parts || []) {
    const found = findText(part);
    if (found) return found;
  }
  return payload?.body?.data ? decode(payload.body.data) : "";
}

function normalize(value: string) {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function sameApplication(app: { company: string; role: string; email_date: string }, company: string, role: string, date: string) {
  const appCompany = normalize(app.company);
  const incomingCompany = normalize(company);
  const companyMatches = appCompany === incomingCompany || appCompany.includes(incomingCompany) || incomingCompany.includes(appCompany);
  if (!companyMatches) return false;
  const appRole = new Set(normalize(app.role).split(" ").filter((word) => word.length > 2));
  const incomingRole = new Set(normalize(role).split(" ").filter((word) => word.length > 2));
  const sharedRoleWords = [...appRole].filter((word) => incomingRole.has(word)).length;
  const roleMatches = appRole.size === 0 || incomingRole.size === 0 || sharedRoleWords >= Math.min(2, appRole.size, incomingRole.size);
  const withinWindow = Math.abs(new Date(date).getTime() - new Date(app.email_date).getTime()) <= 180 * 24 * 60 * 60 * 1000;
  return roleMatches && withinWindow;
}

function sameCompanyWithinWindow(app: { company: string; email_date: string }, company: string, date: string) {
  const appCompany = normalize(app.company);
  const incomingCompany = normalize(company);
  const companyMatches = appCompany === incomingCompany || appCompany.includes(incomingCompany) || incomingCompany.includes(appCompany);
  return companyMatches && Math.abs(new Date(date).getTime() - new Date(app.email_date).getTime()) <= 60 * 24 * 60 * 60 * 1000;
}

function isGenericCompany(company: string) {
  return /^(unknown company|employer not shown|indeed apply|linkedin|internshala|workable)/i.test(company.trim());
}

function sameRoleWithinWindow(app: { role: string; email_date: string }, role: string, date: string) {
  const words = new Set(normalize(app.role).split(" ").filter((word) => word.length > 3));
  const incoming = new Set(normalize(role).split(" ").filter((word) => word.length > 3));
  const shared = [...words].filter((word) => incoming.has(word)).length;
  return shared >= 1 && Math.abs(new Date(date).getTime() - new Date(app.email_date).getTime()) <= 180 * 24 * 60 * 60 * 1000;
}

function statusRank(status: string) {
  return ({ Review: 0, Applied: 1, Interview: 2, Rejected: 3, Offer: 3 } as Record<string, number>)[status] ?? 0;
}

function shouldAdvanceStatus(current: string, next: string) {
  return next !== "Review" && (current === "Review" || statusRank(next) >= statusRank(current));
}

export async function POST(request: NextRequest) {
  const denied = requireAuth(request); if (denied) return denied;
  if (syncInProgress) return NextResponse.json({ error: "A mailbox sync is already running. Try again in a moment." }, { status: 409 });
  syncInProgress = true;
  try {
    const store = await readStore();
    const mailboxes = store.mailboxes;
    let imported = 0;
    for (const mailbox of mailboxes) {
      const auth = oauthClient();
      const refreshToken = decryptToken(mailbox.refresh_token);
      if (!mailbox.refresh_token.startsWith("v1:")) mailbox.refresh_token = encryptToken(refreshToken);
      auth.setCredentials({ refresh_token: refreshToken });
      const gmail = google.gmail({ version: "v1", auth });
      // `in:anywhere` includes Inbox, Sent, Archive, and other non-trash mail. This is
      // required for applications the user sent directly to a hiring team.
      // Always read the newest page. A persistent Gmail page token can point
      // past new mail after the mailbox changes, causing fresh confirmations to
      // be skipped. Existing records are deduplicated by message/thread IDs.
      const listed = await gmail.users.messages.list({ userId: "me", q: 'in:anywhere newer_than:2y {application "thank you for applying" "thanks for applying" "application was sent to" "indeed application" "with reference to your application" "your recent application" "screening round invitation" "interview invite from" "not been selected for" "new message from" "I am writing to apply" "application details" "application for"} -{"job alert" "job digest" "jobs matching" "recommended jobs" "job recommendations" fraudsters}', maxResults: 50 });
      for (const item of listed.data.messages || []) {
        if (!item.id) continue;
        const message = await gmail.users.messages.get({ userId: "me", id: item.id, format: "full" });
        const headers = message.data.payload?.headers || [];
        const header = (name: string) => headers.find((h) => h.name?.toLowerCase() === name)?.value || "";
        const subject = header("subject");
        const from = header("from");
        const body = findText(message.data.payload).slice(0, 12000);
        const status = classify(subject, body);
        if (!subject) continue;
        const date = new Date(Number(message.data.internalDate || Date.now())).toISOString();
        const sentByUser = /<([^>]+)>/.exec(from)?.[1]?.toLowerCase() === mailbox.email.toLowerCase() || (message.data.labelIds || []).includes("SENT");
        const event = detectApplicationEvent(subject, body, from, sentByUser);
        const company = extractCompany(from, subject, body, header("to"));
        const role = extractRole(subject, body);
        const confidence = event === "submission" ? applicationConfidence(subject, body, company, role, sentByUser) : "low";
        const existingMessage = store.applications.find((app) => app.email_id === item.id || app.email_ids?.includes(item.id!));
        if (existingMessage) {
          // A previous sync may have stored a generic portal name before the
          // employer could be extracted. Enrich that same record on later syncs.
          if (isGenericCompany(existingMessage.company) && !isGenericCompany(company)) existingMessage.company = company;
          if ((existingMessage.role === "Role to review" || existingMessage.role === "Cyber Security Intern") && role && role !== "Role to review") existingMessage.role = role;
          if (message.data.threadId) existingMessage.thread_id = message.data.threadId;
          continue;
        }
        const trackedThread = store.applications.find((app) => app.mailbox_id === mailbox.id && message.data.threadId && (app.thread_id === message.data.threadId || app.thread_ids?.includes(message.data.threadId)));
        if (trackedThread) {
          if (["Interview", "Offer", "Rejected", "Applied"].includes(status) && date > (trackedThread.email_date || "") && shouldAdvanceStatus(trackedThread.status, status)) trackedThread.status = status;
          trackedThread.email_ids = [...new Set([...(trackedThread.email_ids || [trackedThread.email_id]), item.id])];
          continue;
        }
        if (!event) continue;
        const matchingApplication = store.applications.find((app) => app.mailbox_id === mailbox.id && sameApplication(app, company, role, date))
          || (event === "submission" ? store.applications.find((app) => app.mailbox_id === mailbox.id && sameCompanyWithinWindow(app, company, date)) : undefined)
          || (event === "submission" && !isGenericCompany(company) ? store.applications.find((app) => app.mailbox_id === mailbox.id && isGenericCompany(app.company) && sameRoleWithinWindow(app, role, date)) : undefined);
        const eventStatus = event === "submission" ? (confidence === "high" ? "Applied" : "Review") : (status === "Review" ? "Applied" : status);
        if (matchingApplication) {
          if (isGenericCompany(matchingApplication.company) && !isGenericCompany(company)) matchingApplication.company = company;
          matchingApplication.email_ids = [...new Set([...(matchingApplication.email_ids || [matchingApplication.email_id]), item.id])];
          matchingApplication.thread_ids = [...new Set([...(matchingApplication.thread_ids || (matchingApplication.thread_id ? [matchingApplication.thread_id] : [])), ...(message.data.threadId ? [message.data.threadId] : [])])];
          if (date > (matchingApplication.email_date || "")) {
            if (shouldAdvanceStatus(matchingApplication.status, eventStatus)) matchingApplication.status = eventStatus;
            matchingApplication.email_date = date;
            matchingApplication.email_subject = subject;
            matchingApplication.email_from = from;
          }
        // Only a message sent by the user can create a new application. Incoming
        // confirmations and recruiter replies may update an existing row, but
        // they are never treated as a new application on their own.
        } else if (event === "submission" && confidence !== "low") {
          store.applications.push({ id: randomUUID(), company, role, status: eventStatus, applied_at: date.slice(0,10), mailbox_id: mailbox.id, email_id: item.id, email_ids: [item.id], thread_id: message.data.threadId || undefined, thread_ids: message.data.threadId ? [message.data.threadId] : [], email_subject: subject, email_from: from, email_date: date, notes: "", created_at: new Date().toISOString() });
          imported++;
        }
      }
      mailbox.last_sync = new Date().toISOString();
      delete mailbox.sync_page_token;
    }
    await writeStore(store);
    return NextResponse.json({ imported, mailboxes: mailboxes.length });
  } catch (error) {
    const providerError = error as { code?: number; response?: { data?: { error?: { message?: string } } } };
    const detail = providerError.response?.data?.error?.message;
    const quota = providerError.code === 403 && /quota|rate limit/i.test(detail || "");
    return NextResponse.json({ error: quota ? "Gmail’s temporary query limit was reached. Wait a minute, then try Sync inboxes again." : detail || (error instanceof Error ? error.message : "Gmail sync failed.") }, { status: quota ? 429 : 502 });
  } finally {
    syncInProgress = false;
  }
}
