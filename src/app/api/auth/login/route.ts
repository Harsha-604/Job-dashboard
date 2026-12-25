import { NextRequest, NextResponse } from "next/server";
import { setSession } from "@/lib/security";
import { timingSafeEqual } from "node:crypto";
export const runtime = "nodejs";
export async function POST(request: NextRequest) { try { const body = await request.json(); const supplied = String(body.password || ""); const expected = process.env.DASHBOARD_PASSWORD || ""; if (!expected || Buffer.byteLength(supplied) !== Buffer.byteLength(expected) || !timingSafeEqual(Buffer.from(supplied), Buffer.from(expected))) return NextResponse.json({ error: "Invalid password" }, { status: 401 }); return setSession(NextResponse.json({ ok: true })); } catch { return NextResponse.json({ error: "Invalid request" }, { status: 400 }); } }
