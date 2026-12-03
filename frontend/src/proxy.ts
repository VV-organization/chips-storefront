import { NextResponse, type NextRequest } from "next/server";

export function proxy(request: NextRequest) {
  const upstream = new URL(process.env.CHIPS_BACKEND_ORIGIN ?? "http://127.0.0.1:5202");
  const path = request.nextUrl.pathname;
  upstream.pathname = path.startsWith("/api") ? path.slice("/api".length) || "/" : path;
  upstream.search = request.nextUrl.search;
  return NextResponse.rewrite(upstream);
}

export const config = { matcher: ["/api/:path*", "/.well-known/vv-admin/manifest.json"] };
