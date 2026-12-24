import { NextResponse } from "next/server";
import { readStore } from "@/lib/db";

export const runtime = "nodejs";
export async function GET() {
  const store = await readStore();
  return NextResponse.json(store.mailboxes.map(({ id, email, connected_at, last_sync }) => ({ id, email, connected_at, last_sync })));
}
