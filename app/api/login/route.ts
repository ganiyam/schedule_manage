import { isIP } from "node:net";
import { NextResponse } from "next/server";
import {
  COOKIE,
  SESSION_MAX_AGE_SECONDS,
  type SessionStore,
  cookieOptions,
  createSessionToken,
  createStoredSession,
  passwordProof,
  sessionStoreConfig,
  safeEqual,
} from "@/auth";

export const dynamic = "force-dynamic";

// 같은 곳에서 계속 틀리면 잠시 막기 (서버가 새로 뜨면 초기화되는 간단한 방식)
const fails = new Map<string, { n: number; t: number }>();
const WINDOW = 10 * 60 * 1000;
const LIMIT = 8;

export async function POST(req: Request) {
  const password = process.env.APP_PASSWORD;
  if (!password) {
    return NextResponse.json(
      { error: "APP_PASSWORD 환경변수를 먼저 설정해주세요" },
      { status: 503 }
    );
  }

  let store: SessionStore | null;
  try {
    store = sessionStoreConfig();
  } catch (error) {
    console.error("Invalid session store configuration", error);
    return NextResponse.json(
      { error: "Supabase 세션 저장소 설정을 확인해주세요" },
      { status: 503 }
    );
  }
  if (process.env.NODE_ENV === "production" && !store) {
    return NextResponse.json(
      { error: "보안 세션을 위해 Supabase 설정이 필요해요" },
      { status: 503 }
    );
  }

  // Vercel overwrites this header, unlike a client-supplied X-Forwarded-For.
  const forwardedIp = req.headers.get("x-vercel-forwarded-for")?.trim() ?? "";
  const ip = isIP(forwardedIp) ? forwardedIp.toLowerCase() : "unknown";
  const now = Date.now();

  if (fails.size > 500) {
    for (const [k, v] of fails) if (now - v.t >= WINDOW) fails.delete(k);
  }

  const rec = fails.get(ip);
  if (rec && now - rec.t < WINDOW && rec.n >= LIMIT) {
    return NextResponse.json(
      { error: "너무 많이 틀렸어요. 잠시 후에 다시 시도해주세요" },
      { status: 429 }
    );
  }

  const body = (await req.json().catch(() => ({}))) as { password?: unknown };
  const input = String(body.password ?? "");

  const ok = safeEqual(await passwordProof(input), await passwordProof(password));
  if (!ok) {
    const fresh = rec && now - rec.t < WINDOW ? rec : { n: 0, t: now };
    fresh.n += 1;
    fails.set(ip, fresh);
    await new Promise((r) => setTimeout(r, 600));
    return NextResponse.json({ error: "비밀번호가 맞지 않아요" }, { status: 401 });
  }

  fails.delete(ip);
  const claims = {
    id: crypto.randomUUID(),
    expiresAt: Math.floor(Date.now() / 1000) + SESSION_MAX_AGE_SECONDS,
  };
  const signingKey = store?.serviceKey ?? password;
  const token = await createSessionToken(password, signingKey, claims);
  if (store) {
    try {
      await createStoredSession(store, claims);
    } catch (error) {
      console.error("Could not create session", error);
      return NextResponse.json(
        { error: "로그인 세션을 저장하지 못했어요. Supabase 설정을 확인해주세요." },
        { status: 503 }
      );
    }
  }

  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, token, {
    ...cookieOptions(req),
    maxAge: Math.max(0, claims.expiresAt - Math.floor(Date.now() / 1000)),
  });
  return res;
}
