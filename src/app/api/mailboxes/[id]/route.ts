import { NextRequest, NextResponse } from "next/server";
import { readStore, writeStore } from "@/lib/db";
import { requireAuth, validOrigin } from "@/lib/security";

export const runtime = "nodejs";
export async function DELETE(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = requireAuth(_request); if (denied) return denied; if (!validOrigin(_request)) return NextResponse.json({ error: "Invalid origin" }, { status: 403 });
  const { id } = await params;
  const store = await readStore();
  store.applications = store.applications.filter((app) => app.mailbox_id !== id);
  store.mailboxes = store.mailboxes.filter((mailbox) => mailbox.id !== id);
  await writeStore(store);
  return NextResponse.json({ ok: true });
}
