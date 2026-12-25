import { NextRequest, NextResponse } from "next/server";
import { readStore } from "@/lib/db";
import { planReconciliation } from "@/lib/gmail";
import { requireAuth } from "@/lib/security";

export const runtime = "nodejs";
// POST is intentionally read-only: messages must be supplied as sanitized preview data.
export async function POST(request: NextRequest) {
  const denied = requireAuth(request); if (denied) return denied;
  let input: { messages?: unknown };
  try { input = await request.json(); } catch { return NextResponse.json({ error: "Malformed JSON" }, { status: 400 }); }
  if (!Array.isArray(input.messages) || input.messages.length > 5000) return NextResponse.json({ error: "messages must be an array of at most 5000 items" }, { status: 400 });
  const store = await readStore();
  const report = planReconciliation(store.applications, input.messages as Parameters<typeof planReconciliation>[1]);
  return NextResponse.json({ dryRun: true, writes: 0, ...report });
}
