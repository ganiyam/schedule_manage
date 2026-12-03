// 비밀번호 로그인에 쓰는 공용 함수 (middleware와 API 둘 다에서 사용)

export const COOKIE = "work_auth";
const MAX_AGE = 60 * 60 * 24 * 30; // 30일

async function hmacHex(key: string, msg: string) {
  const enc = new TextEncoder();
  const k = await crypto.subtle.importKey(
    "raw",
    enc.encode(key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", k, enc.encode(msg));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

/** 비밀번호로 만든 로그인 증표. 비밀번호를 바꾸면 기존 로그인은 모두 풀려요. */
export function sessionToken(password: string) {
  return hmacHex(password, "work-log-session-v1");
}

/** 글자 하나씩 끝까지 비교해서, 비교 시간으로 비밀번호를 추측하지 못하게 함 */
export function safeEqual(a: string, b: string) {
  let diff = a.length ^ b.length;
  const n = Math.max(a.length, b.length);
  for (let i = 0; i < n; i++) {
    diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  }
  return diff === 0;
}

/** https로 접속했을 때만 Secure 쿠키로 (http://localhost에서 사파리 로그인이 막히는 문제 방지) */
export function cookieOptions(req: Request) {
  const proto =
    req.headers.get("x-forwarded-proto") ?? new URL(req.url).protocol.replace(":", "");
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: proto === "https",
    path: "/",
    maxAge: MAX_AGE,
  };
}
