"use client";

import { FormEvent, useState } from "react";

export default function LoginPage() {
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setLoading(true);

    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      const body = (await res.json().catch(() => null)) as
        | { error?: unknown }
        | null;

      if (!res.ok) {
        setError(
          typeof body?.error === "string"
            ? body.error
            : "로그인하지 못했어요. 다시 시도해주세요."
        );
        return;
      }

      const next = new URLSearchParams(window.location.search).get("next");
      const destination =
        next?.startsWith("/") && !next.startsWith("//") ? next : "/";
      const url = new URL(destination, window.location.origin);
      window.location.replace(
        url.origin === window.location.origin
          ? `${url.pathname}${url.search}${url.hash}`
          : "/"
      );
    } catch {
      setError("서버에 연결하지 못했어요. 다시 시도해주세요.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="wrap login">
      <section className="card login-card">
        <h1>일정 공유 숭숭</h1>
        <p>계속하려면 비밀번호를 입력해주세요.</p>
        <form onSubmit={login}>
          <label className="field">
            <span>비밀번호</span>
            <input
              type="password"
              autoComplete="current-password"
              autoFocus
              required
              value={password}
              onChange={(event) => setPassword(event.target.value)}
            />
          </label>
          {error && (
            <p className="login-error" role="alert">
              {error}
            </p>
          )}
          <button className="btn login-submit" type="submit" disabled={loading}>
            {loading ? "확인 중..." : "로그인"}
          </button>
        </form>
      </section>
    </main>
  );
}
