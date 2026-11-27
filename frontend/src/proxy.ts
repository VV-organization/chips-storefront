import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const upstream = new URL(process.env.CHIPS_BACKEND_ORIGIN ?? "http://127.0.0.1:5202");
  upstream.pathname = request.nextUrl.pathname.slice("/api".length) || "/";
  upstream.search = request.nextUrl.search;
  return NextResponse.rewrite(upstream);
}

export const config = { matcher: "/api/:path*" };
