import { NextRequest, NextResponse } from "next/server";
import { readStore } from "@/lib/db";
import { requireAuth } from "@/lib/security";

export const runtime = "nodejs";
export async function GET(request: NextRequest) {
  const denied = requireAuth(request); if (denied) return denied;
  const store = await readStore();
  return NextResponse.json(store.mailboxes.map(({ id, email, connected_at, last_sync }) => ({ id, email, connected_at, last_sync })));
}
