"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import "./extra.css";
import {
  Draft,
  DOW,
  EventItem,
  NONE_KEY,
  Parsed,
  bossKey,
  emptyDraft,
  fmtTotals,
  groupByBoss,
  labelDate,
  lineText,
  parseLines,
  shortDate,
  toCsv,
  todayStr,
} from "./lib";

type Tab = "list" | "calendar" | "report" | "import";

function calendarDate(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

async function copyText(text: string) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    const ta = document.createElement("textarea");
    ta.value = text;
    document.body.appendChild(ta);
    ta.select();
    document.execCommand("copy");
    ta.remove();
  }
}

export default function Home() {
  const [events, setEvents] = useState<EventItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<Tab>("list");
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const now = new Date();
    return new Date(now.getFullYear(), now.getMonth(), 1);
  });
  const [selectedDate, setSelectedDate] = useState(todayStr());
  const [filter, setFilter] = useState<string>("전체");
  const [q, setQ] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");

  const year = new Date().getFullYear();
  const [from, setFrom] = useState(`${year}-01-01`);
  const [to, setTo] = useState(`${year}-12-31`);
  const [open, setOpen] = useState<string | null>(null);

  const [pasteText, setPasteText] = useState("");
  const [preview, setPreview] = useState<{ ok: Parsed[]; skipped: string[] } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/events", { cache: "no-store" });
      if (res.status === 401) {
        // 로그인이 풀렸으면 로그인 화면으로
        window.location.href = "/login";
        return;
      }
      if (!res.ok) {
        // 저장소(Supabase) 연결 문제 등: 빈 목록으로 오해하지 않게 알려주기
        const j = await res.json().catch(() => ({}));
        showToast(j.error || "기록을 불러오지 못했어요");
        return;
      }
      setEvents(await res.json());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  function showToast(msg: string) {
    setToast(msg);
    setTimeout(() => setToast(""), 2000);
  }

  const bossGroups = useMemo(() => groupByBoss(events), [events]);

  const filtered = useMemo(() => {
    const needle = q.trim();
    return events
      .filter((e) => {
        if (filter === "전체") return true;
        if (filter === NONE_KEY) return !e.boss.trim();
        return bossKey(e.boss) === filter;
      })
      .filter((e) => !dateFilter || e.date === dateFilter)
      .filter(
        (e) =>
          !needle ||
          [e.place, e.workers, e.items, e.boss, e.memo].join(" ").includes(needle)
      )
      .sort((a, b) => b.date.localeCompare(a.date) || a.place.localeCompare(b.place, "ko"));
  }, [events, filter, q, dateFilter]);

  const byDate = useMemo(() => {
    const map = new Map<string, EventItem[]>();
    for (const e of filtered) {
      if (!map.has(e.date)) map.set(e.date, []);
      map.get(e.date)!.push(e);
    }
    return Array.from(map.entries());
  }, [filtered]);

  const calendarDays = useMemo(() => {
    const firstDay = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
    const start = new Date(firstDay.getFullYear(), firstDay.getMonth(), -firstDay.getDay() + 1);
    return Array.from({ length: 42 }, (_, index) => {
      const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
      return { date, key: calendarDate(date) };
    });
  }, [calendarMonth]);
  const calendarEvents = useMemo(() => {
    const map = new Map<string, EventItem[]>();
    for (const event of events) {
      if (!map.has(event.date)) map.set(event.date, []);
      map.get(event.date)!.push(event);
    }
    return map;
  }, [events]);
  const selectedDayEvents = useMemo(
    () =>
      [...(calendarEvents.get(selectedDate) ?? [])].sort((a, b) =>
        a.place.localeCompare(b.place, "ko")
      ),
    [calendarEvents, selectedDate]
  );

  const reportEvents = useMemo(
    () => events.filter((e) => e.date >= from && e.date <= to),
    [events, from, to]
  );
  const reportGroups = useMemo(() => groupByBoss(reportEvents), [reportEvents]);

  async function save() {
    if (!draft) return;
    setError("");
    if (!draft.date) return setError("날짜를 골라주세요");
    if (!draft.place.trim() && !draft.workers.trim() && !draft.boss.trim()) {
      return setError("현장, 작업자, 사장님 중 하나는 적어주세요");
    }
    const res = await fetch("/api/events", {
      method: draft.id ? "PUT" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(draft),
    });
    if (!res.ok) {
      const j = await res.json().catch(() => ({}));
      return setError(j.error || "저장에 실패했어요");
    }
    setDraft(null);
    await load();
    showToast(draft.id ? "수정했어요" : "추가했어요");
  }

  async function remove(id: string) {
    if (!confirm("이 줄을 삭제할까요?")) return;
    await fetch(`/api/events?id=${id}`, { method: "DELETE" });
    await load();
    showToast("삭제했어요");
  }

  async function copyForKakao() {
    if (filtered.length === 0) return showToast("복사할 내용이 없어요");
    const asc = [...filtered].sort(
      (a, b) => a.date.localeCompare(b.date) || a.place.localeCompare(b.place, "ko")
    );
    await copyText(asc.map(lineText).join("\n"));
    showToast("복사했어요! 카톡에 붙여넣기 하세요");
  }

  function groupText(g: (typeof reportGroups)[number]) {
    const head = `[${g.label}] ${from} ~ ${to} (${g.events.length}건)`;
    const totals = fmtTotals(g.totals);
    const lines = g.events.map((e) => {
      const workers = e.workers.replace(/\s*,\s*/g, " ");
      return `${shortDate(e.date)} ${[e.place, workers, e.items].filter(Boolean).join(" ")}`;
    });
    return [head, totals, "", ...lines].join("\n");
  }

  function downloadCsv() {
    const rows: string[][] = [["사장님", "날짜", "현장", "작업자", "항목", "메모"]];
    for (const g of reportGroups) {
      for (const e of g.events) {
        rows.push([e.boss || "미지정", e.date, e.place, e.workers, e.items, e.memo]);
      }
    }
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `사장님별보고_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function analyze() {
    setPreview(parseLines(pasteText));
  }

  async function register() {
    if (!preview || preview.ok.length === 0) return;
    const res = await fetch("/api/events", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(preview.ok),
    });
    if (!res.ok) return showToast("등록에 실패했어요");
    const j = await res.json();
    setPasteText("");
    setPreview(null);
    await load();
    setTab("list");
    showToast(`${j.added}건 등록${j.skipped ? `, 중복/오류 ${j.skipped}건 제외` : ""}`);
  }

  return (
    <main className="wrap">
      <header className="top">
        <div>
          <h1>작업 일지</h1>
          <p>날짜 · 현장 · 작업자 · 항목 · 누구 사장님 꺼</p>
        </div>
        <button
          className="btn ghost small"
          onClick={async () => {
            await fetch("/api/logout", { method: "POST" });
            window.location.href = "/login";
          }}
        >
          잠그기
        </button>
      </header>

      <nav className="tabs">
        <button className={`tab ${tab === "list" ? "on" : ""}`} onClick={() => setTab("list")}>
          목록
        </button>
        <button className={`tab ${tab === "calendar" ? "on" : ""}`} onClick={() => setTab("calendar")}>
          달력
        </button>
        <button className={`tab ${tab === "report" ? "on" : ""}`} onClick={() => setTab("report")}>
          사장님별 보고
        </button>
        <button className={`tab ${tab === "import" ? "on" : ""}`} onClick={() => setTab("import")}>
          카톡 붙여넣기
        </button>
      </nav>

      {tab === "list" && (
        <>
          <div className="filters">
            <input
              placeholder="현장, 이름 검색"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
            />
          </div>

          {bossGroups.length > 0 && (
            <div className="chips">
              {["전체", ...bossGroups.map((g) => g.key)].map((k) => {
                const g = bossGroups.find((x) => x.key === k);
                return (
                  <button
                    key={k}
                    className={`chip ${filter === k ? "on" : ""}`}
                    onClick={() => setFilter(k)}
                  >
                    {k === "전체" ? "전체" : g?.label}
                  </button>
                );
              })}
            </div>
          )}

          {loading ? (
            <div className="empty">불러오는 중…</div>
          ) : byDate.length === 0 ? (
            <div className="empty">
              아직 기록이 없어요.
              <br />
              카톡에 쓰던 내용을 <b>카톡 붙여넣기</b> 탭에 붙여넣거나
              <br />
              아래 버튼으로 하나씩 추가해보세요.
            </div>
          ) : (
            byDate.map(([date, list]) => (
              <section className="day" key={date}>
                <div className="day-head">
                  <span>{labelDate(date)}</span>
                  {date === todayStr() && <span className="today">오늘</span>}
                  <small>{list.length}건</small>
                </div>
                {list.map((e) => (
                  <article className="item" key={e.id}>
                    <div>
                      <div className="place">{e.place || "현장 미입력"}</div>
                      {e.workers && <div className="workers">{e.workers}</div>}
                      <div className="tags">
                        {e.items &&
                          e.items.split(/\s+/).map((t, i) => (
                            <span className="tag" key={i}>
                              {t}
                            </span>
                          ))}
                        {e.boss ? (
                          <span className="tag boss">{e.boss}꺼</span>
                        ) : (
                          <span className="tag warn">사장님 미지정</span>
                        )}
                      </div>
                      {e.memo && <div className="memo">{e.memo}</div>}
                    </div>
                    <div className="acts">
                      <button className="icon" onClick={() => setDraft({ ...e })}>
                        수정
                      </button>
                      <button className="icon del" onClick={() => remove(e.id)}>
                        삭제
                      </button>
                    </div>
                  </article>
                ))}
              </section>
            ))
          )}

          <div className="fab">
            <button className="btn ghost" onClick={copyForKakao}>
              카톡용 복사
            </button>
            <button
              className="btn"
              onClick={() => {
                setError("");
                setDraft(emptyDraft(filter !== "전체" && filter !== NONE_KEY ? bossGroups.find((g) => g.key === filter)?.label ?? "" : ""));
              }}
            >
              + 추가
            </button>
          </div>
        </>
      )}

      {tab === "calendar" && (
        <>
          <section className="calendar">
            <div className="calendar-header">
              <button
                className="calendar-arrow"
                aria-label="이전 달"
                onClick={() => {
                  const month = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
                  setCalendarMonth(month);
                  setSelectedDate(calendarDate(month));
                }}
              >
                ‹
              </button>
              <h2>{calendarMonth.getFullYear()}년 {calendarMonth.getMonth() + 1}월</h2>
              <button
                className="calendar-arrow"
                aria-label="다음 달"
                onClick={() => {
                  const month = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
                  setCalendarMonth(month);
                  setSelectedDate(calendarDate(month));
                }}
              >
                ›
              </button>
              <button
                className="btn ghost small calendar-today"
                onClick={() => {
                  const today = new Date();
                  setCalendarMonth(new Date(today.getFullYear(), today.getMonth(), 1));
                  setSelectedDate(todayStr());
                }}
              >
                오늘
              </button>
            </div>
            <div className="calendar-weekdays" aria-hidden="true">
              {DOW.map((day) => <span key={day}>{day}</span>)}
            </div>
            <div className="calendar-grid">
              {calendarDays.map(({ date, key }) => {
                const dayEvents = calendarEvents.get(key) ?? [];
                const isCurrentMonth = date.getMonth() === calendarMonth.getMonth();
                const isToday = key === todayStr();
                return (
                  <button
                    className={[
                      "calendar-day",
                      !isCurrentMonth && "outside",
                      key === selectedDate && "selected",
                      isToday && "today",
                    ].filter(Boolean).join(" ")}
                    key={key}
                    aria-label={`${date.getFullYear()}년 ${date.getMonth() + 1}월 ${date.getDate()}일, 일정 ${dayEvents.length}건`}
                    aria-pressed={key === selectedDate}
                    onClick={() => {
                      setSelectedDate(key);
                      if (!isCurrentMonth) {
                        setCalendarMonth(new Date(date.getFullYear(), date.getMonth(), 1));
                      }
                    }}
                  >
                    <span className="calendar-number">{date.getDate()}</span>
                    {dayEvents.length > 0 && (
                      <span className="calendar-count">{dayEvents.length}건</span>
                    )}
                  </button>
                );
              })}
            </div>
          </section>

          <section className="calendar-selected">
            <div className="calendar-selected-head">
              <div className="day-head">
                <span>{labelDate(selectedDate)}</span>
                {selectedDate === todayStr() && <span className="today">오늘</span>}
                <small>{selectedDayEvents.length}건</small>
              </div>
              <button
                className="btn small"
                onClick={() => {
                  setError("");
                  setDraft({ ...emptyDraft(), date: selectedDate });
                }}
              >
                + 추가
              </button>
            </div>
            {selectedDayEvents.length === 0 ? (
              <div className="empty calendar-empty">이 날짜에 등록된 일정이 없어요.</div>
            ) : (
              selectedDayEvents.map((e) => (
                <article className="item" key={e.id}>
                  <div>
                    <div className="place">{e.place || "현장 미입력"}</div>
                    {e.workers && <div className="workers">{e.workers}</div>}
                    <div className="tags">
                      {e.items &&
                        e.items.split(/\s+/).map((tag, index) => (
                          <span className="tag" key={index}>{tag}</span>
                        ))}
                      {e.boss ? (
                        <span className="tag boss">{e.boss}꺼</span>
                      ) : (
                        <span className="tag warn">사장님 미지정</span>
                      )}
                    </div>
                    {e.memo && <div className="memo">{e.memo}</div>}
                  </div>
                  <div className="acts">
                    <button className="icon" onClick={() => setDraft({ ...e })}>수정</button>
                    <button className="icon del" onClick={() => remove(e.id)}>삭제</button>
                  </div>
                </article>
              ))
            )}
          </section>
        </>
      )}

      {tab === "report" && (
        <>
          <div className="period">
            <div>
              <label>시작일</label>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
            </div>
            <div>
              <label>종료일</label>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
            </div>
          </div>

          <p className="summary">
            총 {reportEvents.length}건 · 사장님 {reportGroups.filter((g) => g.key !== NONE_KEY).length}명
            {reportGroups.some((g) => g.key === NONE_KEY) && " · 사장님 미지정 있음"}
          </p>

          {reportGroups.length === 0 ? (
            <div className="empty">이 기간에 기록이 없어요.</div>
          ) : (
            <>
              <button className="btn ghost small" style={{ marginBottom: 12 }} onClick={downloadCsv}>
                엑셀(CSV)로 내려받기
              </button>

              {reportGroups.map((g) => (
                <div className="card" key={g.key}>
                  <div className="row">
                    <div>
                      <h3>{g.label}</h3>
                      <div className="meta">
                        {g.events.length}건
                        {g.variants.length > 1 && ` · ${g.variants.join(", ")} 합쳐서 집계`}
                      </div>
                    </div>
                  </div>
                  <div className="totals">{fmtTotals(g.totals)}</div>
                  <div className="btns">
                    <button
                      className="btn small"
                      onClick={async () => {
                        await copyText(groupText(g));
                        showToast(`${g.label} 보고 내용을 복사했어요`);
                      }}
                    >
                      보고 내용 복사
                    </button>
                    <button
                      className="btn ghost small"
                      onClick={() => setOpen(open === g.key ? null : g.key)}
                    >
                      {open === g.key ? "접기" : "내역 보기"}
                    </button>
                  </div>
                  {open === g.key && (
                    <div className="lines">
                      {g.events.map((e) => (
                        <div key={e.id}>
                          <b>{shortDate(e.date)}</b>
                          {[e.place, e.workers.replace(/\s*,\s*/g, " "), e.items]
                            .filter(Boolean)
                            .join(" ")}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </>
          )}
        </>
      )}

      {tab === "import" && (
        <>
          <p className="hint">
            카톡에 쓰던 줄을 그대로 붙여넣으세요. 한 줄에 하나씩, 이런 모양이면 돼요.
            <br />
            <b>11월27일 평택 조남경 경비3 김환곤형님꺼</b>
            <br />
            날짜 → 현장 → 작업자들 → 기계/식대/경비 → <b>○○꺼</b>(누구 사장님 건지) 순서로 나눠서 읽어요.
          </p>
          <textarea
            className="paste"
            placeholder="여기에 붙여넣기"
            value={pasteText}
            onChange={(e) => {
              setPasteText(e.target.value);
              setPreview(null);
            }}
          />
          <div style={{ display: "flex", gap: 8, marginTop: 10 }}>
            <button className="btn" style={{ flex: 1 }} onClick={analyze} disabled={!pasteText.trim()}>
              나눠서 확인하기
            </button>
          </div>

          {preview && (
            <div className="card" style={{ marginTop: 14 }}>
              <h3>{preview.ok.length}건 인식했어요</h3>
              <div className="meta">
                등록 전에 아래 내용이 맞는지 확인해보세요.
                {preview.skipped.length > 0 && ` (읽지 못한 줄 ${preview.skipped.length}개)`}
              </div>
              <div style={{ marginTop: 8 }}>
                {preview.ok.map((p, i) => (
                  <div className="preview-item" key={i}>
                    <b>{shortDate(p.date)}</b> {p.place}
                    <div className="workers">{p.workers || "작업자 없음"}</div>
                    <div className="tags">
                      {p.items && <span className="tag">{p.items}</span>}
                      {p.boss ? (
                        <span className="tag boss">{p.boss}꺼</span>
                      ) : (
                        <span className="tag warn">사장님 없음</span>
                      )}
                    </div>
                  </div>
                ))}
              </div>
              {preview.skipped.length > 0 && (
                <div className="lines">
                  <div className="meta">읽지 못한 줄</div>
                  {preview.skipped.map((s, i) => (
                    <div className="skipped" key={i}>
                      {s}
                    </div>
                  ))}
                </div>
              )}
              <div className="btns">
                <button className="btn" onClick={register} disabled={preview.ok.length === 0}>
                  {preview.ok.length}건 등록하기
                </button>
              </div>
            </div>
          )}
        </>
      )}

      {draft && (
        <div className="sheet-bg" onClick={() => setDraft(null)}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <h2>{draft.id ? "기록 수정" : "기록 추가"}</h2>

            <div className="field">
              <label>날짜</label>
              <input
                type="date"
                value={draft.date}
                onChange={(e) => setDraft({ ...draft, date: e.target.value })}
              />
            </div>

            <div className="field">
              <label>현장</label>
              <input
                value={draft.place}
                placeholder="예: 평택, 군포"
                maxLength={60}
                onChange={(e) => setDraft({ ...draft, place: e.target.value })}
              />
            </div>

            <div className="field">
              <label>작업자 (쉼표나 띄어쓰기로 구분)</label>
              <input
                value={draft.workers}
                placeholder="예: 조남경, 신성진"
                maxLength={200}
                onChange={(e) => setDraft({ ...draft, workers: e.target.value })}
              />
            </div>

            <div className="field">
              <label>항목 (기계 / 식대 / 경비 + 숫자)</label>
              <input
                value={draft.items}
                placeholder="예: 기계1 식대6 경비3"
                maxLength={120}
                onChange={(e) => setDraft({ ...draft, items: e.target.value })}
              />
            </div>

            <div className="field">
              <label>누구 사장님 꺼</label>
              <input
                value={draft.boss}
                placeholder="예: 김환곤형님"
                maxLength={40}
                onChange={(e) => setDraft({ ...draft, boss: e.target.value })}
              />
              {bossGroups.filter((g) => g.key !== NONE_KEY).length > 0 && (
                <div className="names">
                  {bossGroups
                    .filter((g) => g.key !== NONE_KEY)
                    .map((g) => (
                      <button
                        key={g.key}
                        type="button"
                        className={`chip ${draft.boss === g.label ? "on" : ""}`}
                        onClick={() => setDraft({ ...draft, boss: g.label })}
                      >
                        {g.label}
                      </button>
                    ))}
                </div>
              )}
            </div>

            <div className="field">
              <label>메모 (선택)</label>
              <textarea
                rows={2}
                value={draft.memo}
                maxLength={200}
                onChange={(e) => setDraft({ ...draft, memo: e.target.value })}
              />
            </div>

            {error && <div className="err">{error}</div>}

            <div className="actions">
              <button className="btn ghost" onClick={() => setDraft(null)}>
                취소
              </button>
              <button className="btn" onClick={save}>
                저장
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && <div className="toast">{toast}</div>}
    </main>
  );
}
