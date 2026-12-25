import { NextRequest, NextResponse } from "next/server";
import { readStore, writeStore } from "@/lib/db";
import { randomUUID } from "node:crypto";

export const runtime = "nodejs";
export async function GET() {
  const store = await readStore();
  // Rows without an application date are reply-only discoveries from the old importer.
  // They are not standalone applications and should not appear in the dashboard.
  const rows = store.applications.filter((app) => Boolean(app.applied_at)).map((app) => ({ ...app, mailbox_email: store.mailboxes.find((m) => m.id === app.mailbox_id)?.email || null }));
  rows.sort((a, b) => (b.email_date || b.applied_at || b.created_at).localeCompare(a.email_date || a.applied_at || a.created_at));
  return NextResponse.json(rows);
}
export async function POST(request: NextRequest) {
  const input = await request.json();
  const company = String(input.company || "").trim();
  const role = String(input.role || "").trim();
  if (!company || !role) return NextResponse.json({ error: "Company and role are required" }, { status: 400 });
  const date = String(input.applied_at || new Date().toISOString().slice(0, 10));
  const store = await readStore();
  const application = { id: randomUUID(), company, role, status: String(input.status || "Applied"), applied_at: date, platform: String(input.platform || "Manual"), job_url: String(input.job_url || ""), mailbox_id: "", email_id: `manual:${randomUUID()}`, email_ids: [], email_subject: "Manually added", email_from: "", email_date: `${date}T12:00:00.000Z`, notes: String(input.notes || ""), created_at: new Date().toISOString() };
  store.applications.push(application);
  await writeStore(store);
  return NextResponse.json(application, { status: 201 });
}
export async function PATCH(request: NextRequest) {
  const { id, status, notes, company, role, platform, applied_at, job_url } = await request.json();
  if (!id) return NextResponse.json({ error: "Missing application id" }, { status: 400 });
  const store = await readStore();
  const application = store.applications.find((app) => app.id === id);
  if (!application) return NextResponse.json({ error: "Application not found" }, { status: 404 });
  if (status) application.status = status;
  if (notes !== undefined) application.notes = notes;
  if (company !== undefined) application.company = String(company).trim();
  if (role !== undefined) application.role = String(role).trim();
  if (platform !== undefined) application.platform = String(platform).trim();
  if (applied_at !== undefined) { application.applied_at = String(applied_at); application.email_date = `${application.applied_at}T12:00:00.000Z`; }
  if (job_url !== undefined) application.job_url = String(job_url).trim();
  await writeStore(store);
  return NextResponse.json({ ok: true });
}
