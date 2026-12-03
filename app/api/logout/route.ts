import { NextResponse } from "next/server";
import { COOKIE, cookieOptions } from "@/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, "", { ...cookieOptions(req), maxAge: 0 });
  return res;
}
