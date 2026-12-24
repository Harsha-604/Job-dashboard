import { NextResponse } from "next/server";
import { oauthClient } from "@/lib/gmail";
import { randomBytes } from "node:crypto";

export const runtime = "nodejs";

export async function GET() {
  try {
    const client = oauthClient();
    const state = randomBytes(24).toString("hex");
    const url = client.generateAuthUrl({
      access_type: "offline",
      prompt: "consent select_account",
      state,
      scope: ["openid", "email", "https://www.googleapis.com/auth/gmail.readonly"],
    });
    const response = NextResponse.redirect(url);
    response.cookies.set("gmail_oauth_state", state, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", maxAge: 600, path: "/" });
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gmail setup is incomplete.";
    return NextResponse.redirect(new URL(`/?setup=${encodeURIComponent(message)}`, process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000"));
  }
}
