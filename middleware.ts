import { NextRequest, NextResponse } from "next/server";
import {
  COOKIE,
  type SessionStore,
  hasStoredSession,
  parseSessionToken,
  sessionStoreConfig,
} from "@/auth";

function sessionUnavailable(req: NextRequest) {
  const message =
    "세션 저장소에 연결할 수 없어요. Supabase 설정과 work_auth_sessions 테이블을 확인해주세요.";
  return req.nextUrl.pathname.startsWith("/api/")
    ? NextResponse.json({ error: message }, { status: 503 })
    : new NextResponse(message, {
        status: 503,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
}

export async function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const password = process.env.APP_PASSWORD;

  // 비밀번호가 설정되지 않은 경우
  if (!password) {
    if (process.env.NODE_ENV === "production") {
      // 배포 환경에서는 아무나 들어오지 못하게 막아둠
      const msg =
        "APP_PASSWORD 환경변수가 설정되지 않아서 막아뒀어요.\n" +
        "Vercel → Settings → Environment Variables에서 APP_PASSWORD를 추가한 뒤 Redeploy 해주세요.";
      return pathname.startsWith("/api/")
        ? NextResponse.json({ error: msg }, { status: 503 })
        : new NextResponse(msg, {
            status: 503,
            headers: { "content-type": "text/plain; charset=utf-8" },
          });
    }
    // 내 컴퓨터에서 개발할 때(npm run dev)는 비밀번호 없이 열림
    return NextResponse.next();
  }

  // 로그인 화면과 로그인 API는 누구나 접근 가능
  if (pathname === "/login" || pathname === "/api/login") {
    return NextResponse.next();
  }

  let store: SessionStore | null;
  try {
    store = sessionStoreConfig();
  } catch (error) {
    console.error("Invalid session store configuration", error);
    return sessionUnavailable(req);
  }
  if (process.env.NODE_ENV === "production" && !store) {
    return sessionUnavailable(req);
  }

  const cookie = req.cookies.get(COOKIE)?.value ?? "";
  if (cookie) {
    try {
      const claims = await parseSessionToken(
        cookie,
        password,
        store?.serviceKey ?? password
      );
      if (
        claims &&
        claims.expiresAt > Math.floor(Date.now() / 1000) &&
        (!store || (await hasStoredSession(store, claims.id)))
      ) {
        return NextResponse.next();
      }
    } catch (error) {
      console.error("Session validation failed", error);
      return sessionUnavailable(req);
    }
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "로그인이 필요해요" }, { status: 401 });
  }

  const url = req.nextUrl.clone();
  url.pathname = "/login";
  url.search = pathname !== "/" ? `?next=${encodeURIComponent(pathname)}` : "";
  return NextResponse.redirect(url);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
