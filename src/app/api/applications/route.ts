import { NextRequest, NextResponse } from "next/server";
import { readStore, writeStore } from "@/lib/db";

export const runtime = "nodejs";
export async function GET() {
  const store = await readStore();
  // Rows without an application date are reply-only discoveries from the old importer.
  // They are not standalone applications and should not appear in the dashboard.
  const rows = store.applications.filter((app) => Boolean(app.applied_at)).map((app) => ({ ...app, mailbox_email: store.mailboxes.find((m) => m.id === app.mailbox_id)?.email || null }));
  rows.sort((a, b) => (b.email_date || b.applied_at || b.created_at).localeCompare(a.email_date || a.applied_at || a.created_at));
  return NextResponse.json(rows);
}
export async function PATCH(request: NextRequest) {
  const { id, status, notes } = await request.json();
  if (!id) return NextResponse.json({ error: "Missing application id" }, { status: 400 });
  const store = await readStore();
  const application = store.applications.find((app) => app.id === id);
  if (!application) return NextResponse.json({ error: "Application not found" }, { status: 404 });
  if (status) application.status = status;
  if (notes !== undefined) application.notes = notes;
  await writeStore(store);
  return NextResponse.json({ ok: true });
}
