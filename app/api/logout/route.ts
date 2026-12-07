import { NextResponse } from "next/server";
import {
  COOKIE,
  type SessionStore,
  cookieOptions,
  parseSessionToken,
  revokeStoredSession,
  sessionStoreConfig,
} from "@/auth";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const password = process.env.APP_PASSWORD;
  let store: SessionStore | null;
  try {
    store = sessionStoreConfig();
    if (process.env.NODE_ENV === "production" && !store) {
      throw new Error("Supabase session store is required in production");
    }
    if (store && password) {
      const token = req.headers
        .get("cookie")
        ?.split(";")
        .map((part) => part.trim())
        .find((part) => part.startsWith(`${COOKIE}=`))
        ?.slice(COOKIE.length + 1);
      if (token) {
        const claims = await parseSessionToken(token, password, store.serviceKey);
        if (claims) await revokeStoredSession(store, claims.id);
      }
    }
  } catch (error) {
    console.error("Could not revoke session", error);
    return NextResponse.json(
      { error: "로그아웃을 완료하지 못했어요. 잠시 후 다시 시도해주세요." },
      { status: 503 }
    );
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, "", { ...cookieOptions(req), maxAge: 0 });
  return res;
}
