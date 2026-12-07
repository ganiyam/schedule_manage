export type EventItem = {
  id: string;
  date: string;
  place: string;
  workers: string;
  items: string;
  amountManwon: number;
  boss: string;
  memo: string;
};

export type Parsed = Omit<EventItem, "id">;
export type Draft = Parsed & { id?: string };

export const DOW = ["일", "월", "화", "수", "목", "금", "토"];

const pad = (n: number) => String(n).padStart(2, "0");

export function todayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function monthDateRange(month: string) {
  const match = month.match(/^(\d{4})-(\d{2})$/);
  if (!match) return null;

  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) return null;

  const endDay = new Date(year, monthNumber, 0).getDate();
  return {
    from: `${year}-${pad(monthNumber)}-01`,
    to: `${year}-${pad(monthNumber)}-${pad(endDay)}`,
  };
}

export function parseDate(s: string) {
  const [y, m, d] = s.split("-").map(Number);
  return new Date(y, m - 1, d);
}

export function labelDate(s: string) {
  const d = parseDate(s);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 (${DOW[d.getDay()]})`;
}

export function md(s: string) {
  const d = parseDate(s);
  return `${d.getMonth() + 1}월${d.getDate()}일`;
}

export function shortDate(s: string) {
  const d = parseDate(s);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function emptyDraft(boss = ""): Draft {
  return {
    date: todayStr(),
    place: "",
    workers: "",
    items: "",
    amountManwon: 0,
    boss,
    memo: "",
  };
}

/** 성필이형 / 성필이형님 / 성필이 → 같은 사람으로 묶기 위한 키 */
export function bossKey(b: string) {
  const t = b.replace(/\s+/g, "");
  return t.replace(/(사장님|사장|형님|형|님)$/, "") || t;
}

/** "기계3 쌍발기1 식대10" → { 기계: 3, 쌍발기: 1, 식대: 10 } */
export function sumItems(list: string[]) {
  const t: Record<string, number> = {};
  for (const s of list) {
    for (const m of s.matchAll(/([가-힣A-Za-z]+)(\d+)/g)) {
      t[m[1]] = (t[m[1]] || 0) + Number(m[2]);
    }
  }
  return t;
}

export function fmtTotals(t: Record<string, number>) {
  const e = Object.entries(t);
  return e.length ? e.map(([k, v]) => `${k} ${v}`).join(" · ") : "항목 없음";
}

export function fmtAmountManwon(amount: number) {
  return new Intl.NumberFormat("ko-KR").format(amount);
}

export type Group = {
  key: string;
  label: string;
  variants: string[];
  events: EventItem[];
  totals: Record<string, number>;
  amountTotalManwon: number;
};

export const NONE_KEY = "__none";

export function groupByBoss(events: EventItem[]): Group[] {
  const map = new Map<string, EventItem[]>();
  for (const e of events) {
    const k = e.boss.trim() ? bossKey(e.boss.trim()) : NONE_KEY;
    if (!map.has(k)) map.set(k, []);
    map.get(k)!.push(e);
  }
  const groups: Group[] = [];
  for (const [key, list] of map) {
    const count = new Map<string, number>();
    for (const e of list) {
      const b = e.boss.trim();
      if (b) count.set(b, (count.get(b) || 0) + 1);
    }
    const variants = Array.from(count.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([b]) => b);
    const sorted = [...list].sort(
      (a, b) => a.date.localeCompare(b.date) || a.place.localeCompare(b.place, "ko")
    );
    groups.push({
      key,
      label: key === NONE_KEY ? "사장님 미지정" : variants[0] || key,
      variants,
      events: sorted,
      totals: sumItems(list.map((e) => e.items)),
      amountTotalManwon: list.reduce(
        (total, event) => total + (event.amountManwon || 0),
        0
      ),
    });
  }
  return groups.sort((a, b) => b.events.length - a.events.length);
}

export type WorkerGroup = {
  key: string;
  name: string;
  groupedByCaller: boolean;
  memberCount: number;
  visits: { date: string; place: string; people: string[] }[];
};

type WorkerAssignment = { name: string; caller?: string };
const CALLER_GROUP_SUFFIX = /^(.+?)\(([가-힣A-Za-z]+?)(\d+)(?:명)?\)$/;

function splitWorkerAssignments(workers: string): WorkerAssignment[] {
  const tokens = workers.split(/[,\s，、]+/).filter(Boolean);
  const assignments: (WorkerAssignment | undefined)[] = new Array(tokens.length);

  for (let index = tokens.length - 1; index >= 0; index--) {
    const match = tokens[index].match(CALLER_GROUP_SUFFIX);
    if (!match) continue;

    const [, person, caller, countText] = match;
    const count = Number(countText);
    const start = index - count + 1;
    if (
      !person ||
      !caller ||
      !Number.isSafeInteger(count) ||
      count < 1 ||
      start < 0 ||
      assignments.slice(start, index + 1).some(Boolean)
    ) {
      assignments[index] = { name: person || tokens[index] };
      continue;
    }

    for (let current = start; current <= index; current++) {
      assignments[current] = {
        name: current === index ? person : tokens[current],
        caller,
      };
    }
  }

  return tokens.flatMap((token, index) => {
    const assignment = assignments[index];
    if (assignment) return /^\d+명?$/.test(assignment.name) ? [] : [assignment];
    const name = token.match(CALLER_GROUP_SUFFIX)?.[1] ?? token;
    return /^\d+명?$/.test(name) ? [] : [{ name }];
  });
}

export function groupByWorker(events: EventItem[]): WorkerGroup[] {
  const map = new Map<
    string,
    {
      name: string;
      groupedByCaller: boolean;
      visits: Map<string, { date: string; place: string; people: Set<string> }>;
    }
  >();

  for (const event of events) {
    for (const assignment of splitWorkerAssignments(event.workers)) {
      const groupedByCaller = Boolean(assignment.caller);
      const name = assignment.caller || assignment.name;
      const key = `${groupedByCaller ? "caller" : "person"}:${name}`;
      if (!map.has(key)) {
        map.set(key, { name, groupedByCaller, visits: new Map() });
      }
      const group = map.get(key)!;
      const visitKey = `${event.date}\0${event.place}`;
      if (!group.visits.has(visitKey)) {
        group.visits.set(visitKey, {
          date: event.date,
          place: event.place,
          people: new Set(),
        });
      }
      const visit = group.visits.get(visitKey)!;
      visit.people.add(assignment.name);
    }
  }

  return Array.from(map, ([key, group]) => {
    const visits = Array.from(group.visits.values())
      .map((visit) => ({ ...visit, people: Array.from(visit.people) }))
      .sort(
        (a, b) =>
          a.date.localeCompare(b.date) || a.place.localeCompare(b.place, "ko")
      );
    return {
      key,
      name: group.name,
      groupedByCaller: group.groupedByCaller,
      memberCount: new Set(visits.flatMap((visit) => visit.people)).size,
      visits,
    };
  }).sort(
    (a, b) =>
      a.name.localeCompare(b.name, "ko") ||
      Number(b.groupedByCaller) - Number(a.groupedByCaller)
  );
}

export function workerReportText(group: WorkerGroup) {
  const lines = group.visits.map((visit) => {
    const place = visit.place || "현장 미입력";
    const people = group.groupedByCaller
      ? `: ${visit.people.join(", ")}`
      : "";
    return `${md(visit.date)} ${place}${people}`;
  });
  const heading = group.groupedByCaller
    ? `${group.name}님, 호출하신 작업자 ${group.memberCount}명의 현장 확인 부탁드립니다.`
    : `${group.name}님, 아래 작업 장소 확인 부탁드립니다.`;
  return [heading, "", ...lines].join("\n");
}

/** 카톡에 쓰던 형식 그대로: 11월27일 평택 조남경 경비3 김환곤형님꺼 */
export function lineText(e: Parsed) {
  const workers = e.workers.replace(/\s*,\s*/g, " ");
  return [
    md(e.date),
    e.place,
    workers,
    e.items,
    e.amountManwon ? String(e.amountManwon) : "",
    e.boss ? `${e.boss}꺼` : "",
  ]
    .filter(Boolean)
    .join(" ");
}

export function amountReportText(group: Group) {
  const lines = group.events.map((event) => {
    const workers = event.workers.replace(/\s*,\s*/g, " ");
    return [
      md(event.date),
      event.place,
      workers,
      event.items,
      event.amountManwon ? String(event.amountManwon) : "",
    ]
      .filter(Boolean)
      .join(" ");
  });
  return [
    group.label,
    "",
    ...lines,
    "",
    `${fmtAmountManwon(group.amountTotalManwon)}만원`,
  ].join("\n");
}

export function toCsv(rows: string[][]) {
  const esc = (v: string) => {
    const safe = /^[\u0000-\u0020]*[=+\-@]/.test(v) ? `'${v}` : v;
    return `"${safe.replace(/"/g, '""')}"`;
  };
  // BOM: 엑셀에서 한글이 깨지지 않게
  return "﻿" + rows.map((r) => r.map(esc).join(",")).join("\r\n");
}

const ITEM_START = /^(기계|식대|경비|쌍발기|마감|장비)/;
const LETTERS_DIGITS = /^[가-힣A-Za-z]+\d+/;
const TITLE_ONLY = /^(사장님|사장|형님|형|님)$/;

export function parseLines(text: string, now = new Date()) {
  const ok: Parsed[] = [];
  const skipped: string[] = [];
  let currentBoss = "";

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (/^\d[\d,]*\s*만원$/.test(line)) continue;
    const bossHeading = line.match(/^(.+?(?:사장님|사장))$/);
    if (bossHeading) {
      currentBoss = bossHeading[1];
      continue;
    }

    const m = line.match(/^(\d{1,2})\s*월\s*(\d{1,2})\s*일\s*(.*)$/);
    if (!m) {
      skipped.push(line);
      continue;
    }
    const month = Number(m[1]);
    const day = Number(m[2]);
    if (month < 1 || month > 12 || day < 1 || day > 31) {
      skipped.push(line);
      continue;
    }

    // "경비3김환곤형님꺼" 처럼 붙어 있는 걸 띄우기
    const rest = m[3].replace(/((?:기계|식대|경비)\d*)(?=[가-힣])/g, "$1 ");
    const tokens = rest.split(/\s+/).filter(Boolean);
    if (tokens.length === 0) {
      skipped.push(line);
      continue;
    }

    // 맨 뒤 "~꺼" = 누구 사장님 건지
    let bossIdx = -1;
    for (let i = tokens.length - 1; i >= 1; i--) {
      if (/[꺼께]$/.test(tokens[i])) {
        bossIdx = i;
        break;
      }
    }
    let boss = "";
    let end = tokens.length;
    if (bossIdx >= 0) {
      boss = tokens[bossIdx].replace(/[꺼께]$/, "");
      end = bossIdx;
      // "김환곤 형님꺼" 처럼 호칭이 따로 떨어진 경우
      if (TITLE_ONLY.test(boss) && end - 1 >= 1) {
        boss = tokens[end - 1] + boss;
        end -= 1;
      }
    }

    const place = tokens[0];
    let body = tokens.slice(1, end);
    let amountManwon = 0;
    const amountToken = body[body.length - 1];
    const amountMatch = amountToken?.match(/^(\d{1,3}(?:,\d{3})+|\d+)(?:만원)?$/);
    if (amountMatch) {
      amountManwon = Number(amountMatch[1].replace(/,/g, ""));
      if (!Number.isSafeInteger(amountManwon) || amountManwon > 2147483647) {
        skipped.push(line);
        continue;
      }
      body = body.slice(0, -1);
    }
    let itemStart = body.findIndex((t) => ITEM_START.test(t) || LETTERS_DIGITS.test(t));
    if (itemStart < 0) itemStart = body.length;

    const workers = body.slice(0, itemStart).join(", ");
    const items = body.slice(itemStart).join(" ");

    // 연도는 올해로. 지금보다 두 달 넘게 미래면 작년 기록으로 봄
    let year = now.getFullYear();
    const guess = new Date(year, month - 1, day);
    if (guess.getTime() - now.getTime() > 60 * 86400000) year -= 1;

    ok.push({
      date: `${year}-${pad(month)}-${pad(day)}`,
      place,
      workers,
      items,
      amountManwon,
      boss: boss || currentBoss,
      memo: "",
    });
  }

  return { ok, skipped };
}
