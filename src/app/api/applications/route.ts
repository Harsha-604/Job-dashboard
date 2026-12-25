import { NextRequest, NextResponse } from "next/server";
import { readStore, writeStore } from "@/lib/db";
import { randomUUID } from "node:crypto";
import { requireAuth, validOrigin } from "@/lib/security";

export const runtime = "nodejs";
const allowedStatuses = new Set(["Applied", "Interview", "Offer", "Rejected", "Review"]);
function validDate(value: string) { return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(new Date(`${value}T12:00:00Z`).getTime()); }
function validUrl(value: string) { if (!value) return true; try { const url = new URL(value); return url.protocol === "https:" || url.protocol === "http:"; } catch { return false; } }
export async function GET(request: NextRequest) {
  const denied = requireAuth(request); if (denied) return denied;
  const store = await readStore();
  // Rows without an application date are reply-only discoveries from the old importer.
  // They are not standalone applications and should not appear in the dashboard.
  const rows = store.applications.filter((app) => Boolean(app.applied_at)).map((app) => ({ ...app, mailbox_email: store.mailboxes.find((m) => m.id === app.mailbox_id)?.email || null }));
  rows.sort((a, b) => (b.email_date || b.applied_at || b.created_at).localeCompare(a.email_date || a.applied_at || a.created_at));
  return NextResponse.json(rows);
}
export async function POST(request: NextRequest) {
  const denied = requireAuth(request); if (denied) return denied; if (!validOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 32_768) return NextResponse.json({ error: "Request too large" }, { status: 413 });
  let input: Record<string, unknown>; try { input = await request.json(); } catch { return NextResponse.json({ error: "Malformed JSON" }, { status: 400 }); }
  const company = String(input.company || "").trim();
  const role = String(input.role || "").trim();
  if (!company || !role) return NextResponse.json({ error: "Company and role are required" }, { status: 400 });
  const date = String(input.applied_at || new Date().toISOString().slice(0, 10));
  const status = String(input.status || "Applied");
  if (company.length > 160 || role.length > 200 || String(input.notes || "").length > 5000 || !allowedStatuses.has(status) || !validDate(date) || !validUrl(String(input.job_url || ""))) return NextResponse.json({ error: "Invalid application fields" }, { status: 400 });
  const store = await readStore();
  const application = { id: randomUUID(), company, role, status, applied_at: date, platform: String(input.platform || "Manual").slice(0, 80), job_url: String(input.job_url || ""), mailbox_id: "", email_id: `manual:${randomUUID()}`, email_ids: [], email_subject: "Manually added", email_from: "", email_date: `${date}T12:00:00.000Z`, notes: String(input.notes || ""), created_at: new Date().toISOString() };
  store.applications.push(application);
  await writeStore(store);
  return NextResponse.json(application, { status: 201 });
}
export async function PATCH(request: NextRequest) {
  const denied = requireAuth(request); if (denied) return denied; if (!validOrigin(request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  if (Number(request.headers.get("content-length") || 0) > 32_768) return NextResponse.json({ error: "Request too large" }, { status: 413 });
  let body: Record<string, unknown>; try { body = await request.json(); } catch { return NextResponse.json({ error: "Malformed JSON" }, { status: 400 }); }
  const { id, status, notes, company, role, platform, applied_at, job_url } = body;
  if (!id) return NextResponse.json({ error: "Missing application id" }, { status: 400 });
  const store = await readStore();
  const application = store.applications.find((app) => app.id === id);
  if (!application) return NextResponse.json({ error: "Application not found" }, { status: 404 });
  if (status !== undefined && !allowedStatuses.has(String(status))) return NextResponse.json({ error: "Invalid status" }, { status: 400 });
  if (company !== undefined && (!String(company).trim() || String(company).length > 160)) return NextResponse.json({ error: "Invalid company" }, { status: 400 });
  if (role !== undefined && (!String(role).trim() || String(role).length > 200)) return NextResponse.json({ error: "Invalid role" }, { status: 400 });
  if (notes !== undefined && String(notes).length > 5000) return NextResponse.json({ error: "Notes are too long" }, { status: 400 });
  if (applied_at !== undefined && !validDate(String(applied_at))) return NextResponse.json({ error: "Invalid date" }, { status: 400 });
  if (job_url !== undefined && !validUrl(String(job_url))) return NextResponse.json({ error: "Invalid job URL" }, { status: 400 });
  if (status) application.status = String(status);
  if (notes !== undefined) application.notes = String(notes);
  if (company !== undefined) application.company = String(company).trim();
  if (role !== undefined) application.role = String(role).trim();
  if (platform !== undefined) application.platform = String(platform).trim();
  if (applied_at !== undefined) { application.applied_at = String(applied_at); application.email_date = `${application.applied_at}T12:00:00.000Z`; }
  if (job_url !== undefined) application.job_url = String(job_url).trim();
  await writeStore(store);
  return NextResponse.json({ ok: true });
}
