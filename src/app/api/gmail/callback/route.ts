import { NextRequest, NextResponse } from "next/server";
import { readStore, writeStore } from "@/lib/db";
import { oauthClient } from "@/lib/gmail";
import { google } from "googleapis";
import { randomUUID } from "node:crypto";
import { encryptToken } from "@/lib/security";

export const runtime = "nodejs";

export async function GET(request: NextRequest) {
  const code = request.nextUrl.searchParams.get("code");
  const state = request.nextUrl.searchParams.get("state");
  const expectedState = request.cookies.get("gmail_oauth_state")?.value;
  if (!state || !expectedState || state !== expectedState) {
    return NextResponse.redirect(new URL("/?setup=Gmail+authorization+expired+or+failed+state+validation", request.url));
  }
  if (!code) return NextResponse.redirect(new URL("/?setup=Google+did+not+return+an+authorization+code", request.url));
  try {
    const client = oauthClient();
    const { tokens } = await client.getToken(code);
    if (!tokens.refresh_token) throw new Error("Google did not return a refresh token. Remove this app from your Google account and try again.");
    client.setCredentials(tokens);
    const profile = await google.oauth2({ version: "v2", auth: client }).userinfo.get();
    const email = profile.data.email;
    if (!email) throw new Error("Google did not provide an email address.");
    const store = await readStore();
    const current = store.mailboxes.find((mailbox) => mailbox.email === email);
    const encryptedToken = encryptToken(tokens.refresh_token);
    if (current) current.refresh_token = encryptedToken;
    else store.mailboxes.push({ id: randomUUID(), email, refresh_token: encryptedToken, connected_at: new Date().toISOString(), last_sync: null });
    await writeStore(store);
    const response = NextResponse.redirect(new URL("/?connected=1", request.url));
    response.cookies.delete("gmail_oauth_state");
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Could not connect Gmail.";
    return NextResponse.redirect(new URL(`/?setup=${encodeURIComponent(message)}`, request.url));
  }
}
