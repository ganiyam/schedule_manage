import { NextResponse } from "next/server";
import { COOKIE, cookieOptions, safeEqual, sessionToken } from "@/auth";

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

  const ip = (req.headers.get("x-forwarded-for") ?? "unknown").split(",")[0].trim();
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

  const ok = safeEqual(await sessionToken(input), await sessionToken(password));
  if (!ok) {
    const fresh = rec && now - rec.t < WINDOW ? rec : { n: 0, t: now };
    fresh.n += 1;
    fails.set(ip, fresh);
    await new Promise((r) => setTimeout(r, 600));
    return NextResponse.json({ error: "비밀번호가 맞지 않아요" }, { status: 401 });
  }

  fails.delete(ip);
  const res = NextResponse.json({ ok: true });
  res.cookies.set(COOKIE, await sessionToken(password), cookieOptions(req));
  return res;
}
