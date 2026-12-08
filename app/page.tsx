"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
// @ts-ignore Next.js handles CSS side-effect imports at build time.
import "./extra.css";
import {
  Draft,
  DOW,
  EventItem,
  NONE_KEY,
  Parsed,
  amountReportText,
  bossKey,
  emptyDraft,
  fmtAmountManwon,
  fmtTotals,
  groupByBoss,
  groupByWorker,
  labelDate,
  lineText,
  monthDateRange,
  parseLines,
  shortDate,
  toCsv,
  todayStr,
  workerReportText,
} from "./lib";

type Tab = "list" | "calendar" | "report" | "people" | "import";
type ToastAction = { label: string; run: () => void | Promise<void> };

function calendarDate(date: Date) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function CalendarDateIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <rect
        x="3"
        y="5"
        width="18"
        height="16"
        rx="2"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M16 3v4M8 3v4M3 10h18"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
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
  const [defaultMonthRange, setDefaultMonthRange] = useState(() => {
    const today = todayStr();
    return monthDateRange(today.slice(0, 7)) ?? { from: today, to: today };
  });
  const [selectedDate, setSelectedDate] = useState(todayStr());
  const [filter, setFilter] = useState<string>("전체");
  const [q, setQ] = useState("");
  const [dateFrom, setDateFrom] = useState(defaultMonthRange.from);
  const [dateTo, setDateTo] = useState(defaultMonthRange.to);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [error, setError] = useState("");
  const [toast, setToast] = useState("");
  const [toastAction, setToastAction] = useState<ToastAction | null>(null);
  const [saving, setSaving] = useState(false);
  const [registering, setRegistering] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<EventItem | null>(null);
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const cancelDeleteRef = useRef<HTMLButtonElement>(null);

  const [period, setPeriod] = useState(defaultMonthRange);
  const { from, to } = period;
  const [open, setOpen] = useState<string | null>(null);

  const [pasteText, setPasteText] = useState("");
  const [preview, setPreview] = useState<{ ok: Parsed[]; skipped: string[] } | null>(null);

  const showToast = useCallback((msg: string, action?: ToastAction) => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
    setToast(msg);
    setToastAction(action ?? null);
    toastTimer.current = setTimeout(() => {
      setToast("");
      setToastAction(null);
      toastTimer.current = null;
    }, action ? 6000 : 2500);
  }, []);

  const updateDefaultMonthRange = useCallback(() => {
    const today = todayStr();
    const nextRange = monthDateRange(today.slice(0, 7)) ?? {
      from: today,
      to: today,
    };
    if (nextRange.from === defaultMonthRange.from) return;

    if (dateFrom === defaultMonthRange.from && dateTo === defaultMonthRange.to) {
      setDateFrom(nextRange.from);
      setDateTo(nextRange.to);
    }
    setPeriod((current) =>
      current.from === defaultMonthRange.from &&
      current.to === defaultMonthRange.to
        ? nextRange
        : current
    );
    setDefaultMonthRange(nextRange);
  }, [dateFrom, dateTo, defaultMonthRange]);

  const load = useCallback(async () => {
    try {
      const res = await fetch("/api/events", { cache: "no-store" });
      if (res.status === 401) {
        // 로그인이 풀렸으면 로그인 화면으로
        window.location.href = "/login";
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { error?: unknown }
          | null;
        showToast(
          typeof body?.error === "string"
            ? body.error
            : "기록을 불러오지 못했어요"
        );
        return false;
      }
      setEvents(await res.json());
      return true;
    } catch {
      showToast("기록을 불러오지 못했어요. 연결을 확인해주세요.");
      return false;
    } finally {
      setLoading(false);
    }
  }, [showToast]);

  useEffect(() => {
    void load();
    const t = setInterval(() => void load(), 20000);
    return () => {
      clearInterval(t);
      if (toastTimer.current) clearTimeout(toastTimer.current);
    };
  }, [load]);

  useEffect(() => {
    updateDefaultMonthRange();
    const timer = window.setInterval(updateDefaultMonthRange, 60_000);
    const handleVisibilityChange = () => {
      if (!document.hidden) updateDefaultMonthRange();
    };
    document.addEventListener("visibilitychange", handleVisibilityChange);
    window.addEventListener("focus", updateDefaultMonthRange);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", handleVisibilityChange);
      window.removeEventListener("focus", updateDefaultMonthRange);
    };
  }, [updateDefaultMonthRange]);

  useEffect(() => {
    if (!deleteTarget) return;
    if (!deletingId) cancelDeleteRef.current?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !deletingId) {
        setDeleteTarget(null);
      }
      if (event.key === "Tab") {
        const dialog = document.querySelector(".confirm-dialog");
        const buttons = dialog?.querySelectorAll<HTMLButtonElement>("button:not(:disabled)");
        if (!buttons?.length) {
          event.preventDefault();
          return;
        }
        const first = buttons[0];
        const last = buttons[buttons.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [deleteTarget, deletingId]);

  const bossGroups = useMemo(() => groupByBoss(events), [events]);

  const filtered = useMemo(() => {
    const needle = q.trim();
    return events
      .filter((e) => {
        if (filter === "전체") return true;
        if (filter === NONE_KEY) return !e.boss.trim();
        return bossKey(e.boss) === filter;
      })
      .filter((e) => (!dateFrom || e.date >= dateFrom) && (!dateTo || e.date <= dateTo))
      .filter(
        (e) =>
          !needle ||
          [e.place, e.workers, e.items, e.boss, e.memo].join(" ").includes(needle)
      )
      .sort((a, b) => b.date.localeCompare(a.date) || a.place.localeCompare(b.place, "ko"));
  }, [events, filter, q, dateFrom, dateTo]);

  const byDate = useMemo(() => {
    const map = new Map<string, EventItem[]>();
    for (const e of filtered) {
      if (!map.has(e.date)) map.set(e.date, []);
      map.get(e.date)!.push(e);
    }
    return Array.from(map.entries());
  }, [filtered]);
  const hasActiveFilters = Boolean(
    q.trim() ||
      dateFrom !== defaultMonthRange.from ||
      dateTo !== defaultMonthRange.to ||
      filter !== "전체"
  );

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
  const workerGroups = useMemo(
    () =>
      groupByWorker(reportEvents).sort(
        (a, b) =>
          Number(b.name === "임성일") - Number(a.name === "임성일")
      ),
    [reportEvents]
  );
  const workerCount = useMemo(
    () =>
      new Set(
        workerGroups.flatMap((group) =>
          group.visits.flatMap((visit) => visit.people)
        )
      ).size,
    [workerGroups]
  );

  async function save() {
    if (!draft || saving) return;
    setError("");
    if (!draft.date) return setError("날짜를 골라주세요");
    if (!draft.place.trim() && !draft.workers.trim() && !draft.boss.trim()) {
      return setError("현장, 작업자, 사장님 중 하나는 적어주세요");
    }
    setSaving(true);
    try {
      const res = await fetch("/api/events", {
        method: draft.id ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { error?: unknown }
          | null;
        setError(
          typeof body?.error === "string" ? body.error : "저장에 실패했어요"
        );
        return;
      }
      setDraft(null);
      if (await load()) showToast(draft.id ? "수정했어요" : "추가했어요");
    } catch {
      setError("저장하지 못했어요. 연결을 확인하고 다시 시도해주세요.");
    } finally {
      setSaving(false);
    }
  }

  async function restore(event: EventItem) {
    const { id: _id, ...item } = event;
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(item),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { error?: unknown }
          | null;
        showToast(
          typeof body?.error === "string"
            ? body.error
            : "삭제를 되돌리지 못했어요"
        );
        return;
      }
      const restored = (await res.json()) as EventItem;
      setEvents((current) => [...current, restored]);
      showToast("삭제를 되돌렸어요");
    } catch {
      showToast("삭제를 되돌리지 못했어요. 연결을 확인해주세요.");
    }
  }

  async function remove(event: EventItem) {
    if (deletingId) return;
    setDeletingId(event.id);
    try {
      const res = await fetch(`/api/events?id=${event.id}`, { method: "DELETE" });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { error?: unknown }
          | null;
        showToast(
          typeof body?.error === "string"
            ? body.error
            : "삭제하지 못했어요"
        );
        return;
      }
      setEvents((current) => current.filter((item) => item.id !== event.id));
      showToast("삭제했어요", {
        label: "되돌리기",
        run: () => restore(event),
      });
    } catch {
      showToast("삭제하지 못했어요. 연결을 확인해주세요.");
    } finally {
      setDeletingId(null);
      setDeleteTarget(null);
    }
  }

  function duplicate(event: EventItem) {
    const { id: _id, ...item } = event;
    setError("");
    setDraft({ ...item, date: todayStr() });
  }

  async function copyForKakao() {
    if (filtered.length === 0) return showToast("복사할 내용이 없어요");
    const asc = [...filtered].sort(
      (a, b) => a.date.localeCompare(b.date) || a.place.localeCompare(b.place, "ko")
    );
    await copyText(asc.map(lineText).join("\n"));
    showToast("복사했어요! 카톡에 붙여넣기 하세요");
  }

  async function copyWorkerMessages(groups: typeof workerGroups) {
    if (groups.length === 0) return showToast("복사할 개인별 기록이 없어요");
    await copyText(groups.map(workerReportText).join("\n\n"));
    showToast(
      groups.length === 1
        ? `${groups[0].name} 확인 문자를 복사했어요`
        : "개인별 확인 문자를 복사했어요"
    );
  }

  function groupText(g: (typeof reportGroups)[number]) {
    return amountReportText(g);
  }

  function downloadCsv(
    groups: typeof reportGroups = reportGroups,
    bossName?: string
  ) {
    const rows: string[][] = [
      ["사장님", "날짜", "현장", "작업자", "항목", "금액(만원)", "메모"],
    ];
    for (const g of groups) {
      for (const e of g.events) {
        rows.push([
          e.boss || "미지정",
          e.date,
          e.place,
          e.workers,
          e.items,
          String(e.amountManwon || 0),
          e.memo,
        ]);
      }
    }
    const blob = new Blob([toCsv(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const safeBossName = bossName?.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "_").trim();
    a.download = `사장님별보고${safeBossName ? `_${safeBossName}` : ""}_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function analyze() {
    setPreview(parseLines(pasteText));
  }

  async function register() {
    if (!preview || preview.ok.length === 0 || registering) return;
    setRegistering(true);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(preview.ok),
      });
      if (!res.ok) {
        const body = (await res.json().catch(() => null)) as
          | { error?: unknown }
          | null;
        showToast(
          typeof body?.error === "string" ? body.error : "등록에 실패했어요"
        );
        return;
      }
      const result = (await res.json()) as { added: number; skipped: number };
      setPasteText("");
      setPreview(null);
      if (await load()) {
        setTab("list");
        showToast(
          `${result.added}건 등록${result.skipped ? `, 중복/오류 ${result.skipped}건 제외` : ""}`
        );
      }
    } catch {
      showToast("등록하지 못했어요. 연결을 확인해주세요.");
    } finally {
      setRegistering(false);
    }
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
            try {
              const res = await fetch("/api/logout", { method: "POST" });
              if (!res.ok) {
                const body = await res.json().catch(() => null);
                showToast(
                  typeof body?.error === "string"
                    ? body.error
                    : "로그아웃을 완료하지 못했어요"
                );
                return;
              }
              window.location.href = "/login";
            } catch {
              showToast("로그아웃을 완료하지 못했어요. 연결을 확인해주세요.");
            }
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
        <button className={`tab ${tab === "people" ? "on" : ""}`} onClick={() => setTab("people")}>
          개인별 확인
        </button>
        <button className={`tab ${tab === "import" ? "on" : ""}`} onClick={() => setTab("import")}>
          카톡 붙여넣기
        </button>
      </nav>

      {tab === "list" && (
        <>
          <div className="filters">
            <input
              type="search"
              placeholder="현장, 이름 검색"
              aria-label="현장 또는 이름 검색"
              value={q}
              onChange={(e) => setQ(e.target.value)}
            />
            <div className="date-input">
              <input
                type="date"
                aria-label="시작일"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
              />
              <CalendarDateIcon />
            </div>
            <div className="date-input">
              <input
                type="date"
                aria-label="종료일"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
              />
              <CalendarDateIcon />
            </div>
            {hasActiveFilters && (
              <button
                className="btn ghost small filter-reset"
                onClick={() => {
                  setQ("");
                  setDateFrom(defaultMonthRange.from);
                  setDateTo(defaultMonthRange.to);
                  setFilter("전체");
                }}
              >
                필터 초기화
              </button>
            )}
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

          {!loading && <p className="summary">검색 결과 {filtered.length}건</p>}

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
                        {e.amountManwon > 0 && (
                          <span className="tag money">
                            {fmtAmountManwon(e.amountManwon)}만원
                          </span>
                        )}
                        {e.boss ? (
                          <span className="tag boss">{e.boss}꺼</span>
                        ) : (
                          <span className="tag warn">사장님 미지정</span>
                        )}
                      </div>
                      {e.memo && <div className="memo">{e.memo}</div>}
                    </div>
                    <div className="acts">
                      <button className="icon" onClick={() => duplicate(e)}>
                        복사
                      </button>
                      <button className="icon" onClick={() => setDraft({ ...e })}>
                        수정
                      </button>
                      <button
                        className="icon del"
                        disabled={deletingId !== null}
                        onClick={() => setDeleteTarget(e)}
                      >
                        {deletingId === e.id ? "삭제 중" : "삭제"}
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
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path
                    d="m15 18-6-6 6-6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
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
                <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                  <path
                    d="m9 18 6-6-6-6"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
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
                      {e.amountManwon > 0 && (
                        <span className="tag money">
                          {fmtAmountManwon(e.amountManwon)}만원
                        </span>
                      )}
                      {e.boss ? (
                        <span className="tag boss">{e.boss}꺼</span>
                      ) : (
                        <span className="tag warn">사장님 미지정</span>
                      )}
                    </div>
                    {e.memo && <div className="memo">{e.memo}</div>}
                  </div>
                  <div className="acts">
                    <button className="icon" onClick={() => duplicate(e)}>복사</button>
                    <button className="icon" onClick={() => setDraft({ ...e })}>수정</button>
                    <button
                      className="icon del"
                      disabled={deletingId !== null}
                      onClick={() => setDeleteTarget(e)}
                    >
                      {deletingId === e.id ? "삭제 중" : "삭제"}
                    </button>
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
              <div className="date-input">
                <input
                  type="date"
                  aria-label="시작일"
                  value={from}
                  onChange={(e) =>
                    setPeriod((current) => ({ ...current, from: e.target.value }))
                  }
                />
                <CalendarDateIcon />
              </div>
            </div>
            <div>
              <label>종료일</label>
              <div className="date-input">
                <input
                  type="date"
                  aria-label="종료일"
                  value={to}
                  onChange={(e) =>
                    setPeriod((current) => ({ ...current, to: e.target.value }))
                  }
                />
                <CalendarDateIcon />
              </div>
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
              <button className="btn ghost small" style={{ marginBottom: 12 }} onClick={() => downloadCsv()}>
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
                  <div className="money-total">
                    금액 합계 {fmtAmountManwon(g.amountTotalManwon)}만원
                  </div>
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
                      onClick={() => downloadCsv([g], g.label)}
                    >
                      개별 엑셀(CSV)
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

      {tab === "people" && (
        <>
          <div className="period">
            <div>
              <label>시작일</label>
              <div className="date-input">
                <input
                  type="date"
                  aria-label="시작일"
                  value={from}
                  onChange={(e) =>
                    setPeriod((current) => ({ ...current, from: e.target.value }))
                  }
                />
                <CalendarDateIcon />
              </div>
            </div>
            <div>
              <label>종료일</label>
              <div className="date-input">
                <input
                  type="date"
                  aria-label="종료일"
                  value={to}
                  onChange={(e) =>
                    setPeriod((current) => ({ ...current, to: e.target.value }))
                  }
                />
                <CalendarDateIcon />
              </div>
            </div>
          </div>

          <p className="hint">
            작업자 이름으로 기록을 분류해 날짜와 현장을 확인 문자로 복사합니다.
            인원수만 입력된 기록(예: 2명)은 개인 목록에서 제외됩니다.
            <br />
            작업자 마지막 이름에 <b>(김환곤3)</b>처럼 적으면 앞의 3명을 <b>김환곤 3명</b>으로 표시합니다.
            <br />
            예: <b>이성진, 강세호, 박재홍(김환곤3)</b>
          </p>
          <p className="summary">
            {from} ~ {to} · 개인 {workerCount}명 · 분류 {workerGroups.length}개
          </p>

          {workerGroups.length === 0 ? (
            <div className="empty">
              이 기간에 분류할 작업자가 없어요.
              <br />
              기록의 작업자 칸에 사람 이름을 입력해 주세요.
            </div>
          ) : (
            <>
              <button
                className="btn"
                style={{ marginBottom: 12 }}
                onClick={() => void copyWorkerMessages(workerGroups)}
              >
                전체 확인 문자 복사
              </button>
              {workerGroups.map((group) => (
                <div
                  className={`card ${group.name === "임성일" ? "worker-leader-card" : ""}`}
                  key={group.key}
                >
                  <div className="row">
                    <div>
                      <h3 className="worker-title">
                        {group.name}
                        {group.groupedByCaller && ` ${group.memberCount}명`}
                        {group.name === "임성일" && (
                          <span className="tag leader">대장</span>
                        )}
                      </h3>
                      <div className="meta">
                        {group.visits.length}곳 방문 기록
                      </div>
                    </div>
                    <button
                      className="btn ghost small"
                      onClick={() => void copyWorkerMessages([group])}
                    >
                      문자 복사
                    </button>
                  </div>
                  <div className="lines">
                    {group.visits.map((visit) => (
                      <div key={`${visit.date}-${visit.place}`}>
                        <b>{shortDate(visit.date)}</b>{" "}
                        {visit.place || "현장 미입력"}
                        {group.groupedByCaller && `: ${visit.people.join(", ")}`}
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </>
          )}
        </>
      )}

      {tab === "import" && (
        <>
          <p className="hint">
            사장님 이름을 첫 줄에 적고, 날짜별 기록을 붙여넣으세요. 각 줄 끝 금액은 만원 단위예요.
            <br />
            <b>김기정사장님</b>
            <br />
            <b>10월1일 김포 2명 대마1대가리 24</b>
            <br />
            금액 뒤에 `만원`을 붙여도 되고, 마지막 합계 줄(예: <b>1,788만원</b>)은 자동으로 건너뜁니다.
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
                    <div className="preview-head">
                      <b>{shortDate(p.date)} {p.place}</b>
                      <button
                        className="icon del"
                        aria-label={`${shortDate(p.date)} ${p.place} 줄 제외`}
                        onClick={() =>
                          setPreview((current) =>
                            current
                              ? {
                                  ...current,
                                  ok: current.ok.filter((_, index) => index !== i),
                                }
                              : current
                          )
                        }
                      >
                        제외
                      </button>
                    </div>
                    <div className="workers">{p.workers || "작업자 없음"}</div>
                    <div className="tags">
                      {p.items && <span className="tag">{p.items}</span>}
                      {p.amountManwon > 0 && (
                        <span className="tag money">
                          {fmtAmountManwon(p.amountManwon)}만원
                        </span>
                      )}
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
                <button
                  className="btn"
                  onClick={register}
                  disabled={preview.ok.length === 0 || registering}
                >
                  {registering ? "등록 중..." : `${preview.ok.length}건 등록하기`}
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
              <div className="date-input">
                <input
                  type="date"
                  aria-label="날짜"
                  value={draft.date}
                  onChange={(e) => setDraft({ ...draft, date: e.target.value })}
                />
                <CalendarDateIcon />
              </div>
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
              <label htmlFor="amount-manwon">금액 (만원 단위)</label>
              <input
                id="amount-manwon"
                type="number"
                min="0"
                max="2147483647"
                step="1"
                inputMode="numeric"
                placeholder="예: 24 = 24만원"
                value={draft.amountManwon || ""}
                onChange={(e) =>
                  setDraft({
                    ...draft,
                    amountManwon: e.target.value ? Number(e.target.value) : 0,
                  })
                }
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
              <button className="btn" onClick={save} disabled={saving}>
                {saving ? "저장 중..." : "저장"}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="confirm-backdrop"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deletingId) {
              setDeleteTarget(null);
            }
          }}
        >
          <section
            className="confirm-dialog"
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            aria-describedby="delete-dialog-description"
          >
            <h2 id="delete-dialog-title">기록을 삭제할까요?</h2>
            <p id="delete-dialog-description">
              {labelDate(deleteTarget.date)} · {deleteTarget.place || "현장 미입력"} 기록입니다.
              삭제 후 잠시 동안 되돌릴 수 있어요.
            </p>
            <div className="confirm-actions">
              <button
                ref={cancelDeleteRef}
                type="button"
                className="btn ghost"
                disabled={deletingId !== null}
                onClick={() => setDeleteTarget(null)}
              >
                취소
              </button>
              <button
                type="button"
                className="btn confirm-delete"
                disabled={deletingId !== null}
                onClick={() => void remove(deleteTarget)}
              >
                {deletingId === deleteTarget.id ? "삭제 중..." : "삭제"}
              </button>
            </div>
          </section>
        </div>
      )}

      {toast && (
        <div className="toast" role="status" aria-live="polite">
          <span>{toast}</span>
          {toastAction && (
            <button
              type="button"
              onClick={() => {
                const action = toastAction;
                setToast("");
                setToastAction(null);
                if (toastTimer.current) clearTimeout(toastTimer.current);
                void action.run();
              }}
            >
              {toastAction.label}
            </button>
          )}
        </div>
      )}
    </main>
  );
}
