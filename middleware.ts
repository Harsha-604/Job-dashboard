import { NextRequest, NextResponse } from "next/server";
export function middleware(request: NextRequest) { if (request.nextUrl.pathname.startsWith("/api/auth/") || request.nextUrl.pathname === "/api/gmail/callback") return NextResponse.next(); return NextResponse.next(); }
export const config = { matcher: ["/api/:path*"] };
