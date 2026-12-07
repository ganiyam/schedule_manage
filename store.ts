// 기록 저장소
// - SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY 가 있으면 Supabase에 저장 (배포용)
// - 없으면 data/events.json 파일에 저장 (내 컴퓨터에서 개발할 때)

import { promises as fs } from "fs";
import path from "path";

export type EventItem = {
  id: string;
  date: string; // YYYY-MM-DD
  place: string; // 현장
  workers: string; // 작업자 (쉼표로 구분)
  items: string; // 항목 (예: 기계1 식대6 경비3)
  amountManwon: number; // 금액 (만원 단위)
  boss: string; // 누구 사장님/형님 꺼
  memo: string;
};

export type NewEvent = Omit<EventItem, "id">;

/** 날짜·현장·작업자·항목·사장님이 모두 같은 기록이 이미 있을 때 */
export class DuplicateError extends Error {}

export type Store = {
  list(): Promise<EventItem[]>;
  insertMany(items: NewEvent[]): Promise<{ added: number }>;
  insertOne(item: NewEvent): Promise<EventItem>;
  update(id: string, item: NewEvent): Promise<EventItem | null>;
  remove(id: string): Promise<void>;
};

const keyOf = (e: NewEvent) => [e.date, e.place, e.workers, e.items, e.boss].join("|");

// ───────────── 파일 저장 (로컬 개발용) ─────────────

const FILE = path.join(process.cwd(), "data", "events.json");

async function readAll(): Promise<EventItem[]> {
  try {
    const raw = await fs.readFile(FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.map((event) => ({
          ...event,
          amountManwon:
            Number.isSafeInteger(event.amountManwon) && event.amountManwon >= 0
              ? event.amountManwon
              : 0,
        }))
      : [];
  } catch {
    return [];
  }
}

async function writeAll(items: EventItem[]) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(items, null, 2), "utf-8");
}

const fileStore: Store = {
  async list() {
    return readAll();
  },

  async insertMany(items) {
    const all = await readAll();
    const seen = new Set(all.map(keyOf));
    let added = 0;
    for (const it of items) {
      const k = keyOf(it);
      if (seen.has(k)) continue;
      seen.add(k);
      all.push({ id: crypto.randomUUID(), ...it });
      added++;
    }
    await writeAll(all);
    return { added };
  },

  async insertOne(item) {
    const all = await readAll();
    if (all.some((e) => keyOf(e) === keyOf(item))) throw new DuplicateError();
    const created: EventItem = { id: crypto.randomUUID(), ...item };
    all.push(created);
    await writeAll(all);
    return created;
  },

  async update(id, item) {
    const all = await readAll();
    const idx = all.findIndex((e) => e.id === id);
    if (idx < 0) return null;
    if (all.some((e) => e.id !== id && keyOf(e) === keyOf(item))) throw new DuplicateError();
    all[idx] = { id, ...item };
    await writeAll(all);
    return all[idx];
  },

  async remove(id) {
    await writeAll((await readAll()).filter((e) => e.id !== id));
  },
};

// ───────────── Supabase 저장 (배포용) ─────────────

// 같은 Supabase 프로젝트의 다른 표(예: todolist)와 이름이 겹치지 않게 work_events 로 씀
const TABLE = "work_events";
const COLUMNS = "id,date,place,workers,items,amount_manwon,boss,memo";
const PAGE = 1000; // Supabase는 한 번에 최대 1000줄까지만 주기 때문에 나눠서 가져옴

type SupabaseEvent = Omit<EventItem, "amountManwon"> & {
  amount_manwon: number;
};

function fromSupabase(event: SupabaseEvent): EventItem {
  const { amount_manwon, ...rest } = event;
  return { ...rest, amountManwon: amount_manwon };
}

function toSupabase(event: NewEvent) {
  const { amountManwon, ...rest } = event;
  return { ...rest, amount_manwon: amountManwon };
}

function supabaseStore(baseUrl: string, key: string): Store {
  const root = `${baseUrl.replace(/\/+$/, "")}/rest/v1`;

  async function call(pathAndQuery: string, init: { method?: string; body?: unknown; prefer?: string } = {}) {
    const headers: Record<string, string> = {
      apikey: key,
      "Content-Type": "application/json",
    };
    // 예전 방식(service_role, eyJ로 시작)은 Authorization 헤더도 필요. 새 방식(sb_secret_)은 apikey만.
    if (key.startsWith("eyJ")) headers.Authorization = `Bearer ${key}`;
    if (init.prefer) headers.Prefer = init.prefer;

    const res = await fetch(`${root}/${pathAndQuery}`, {
      method: init.method ?? "GET",
      headers,
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      cache: "no-store",
    });
    if (!res.ok) {
      if (res.status === 409) throw new DuplicateError();
      const text = await res.text().catch(() => "");
      throw new Error(`Supabase ${res.status}: ${text.slice(0, 300)}`);
    }
    return res;
  }

  return {
    async list() {
      const out: EventItem[] = [];
      for (let offset = 0; offset < 200000; offset += PAGE) {
        const res = await call(
          `${TABLE}?select=${COLUMNS}&order=date.desc,created_at.desc,id.asc&limit=${PAGE}&offset=${offset}`
        );
        const rows = (await res.json()) as SupabaseEvent[];
        out.push(...rows.map(fromSupabase));
        if (rows.length < PAGE) break;
      }
      return out;
    },

    async insertMany(items) {
      let added = 0;
      for (let i = 0; i < items.length; i += 500) {
        const res = await call(`${TABLE}?on_conflict=date,place,workers,items,boss&select=id`, {
          method: "POST",
          body: items.slice(i, i + 500).map(toSupabase),
          // 이미 있는 줄은 건너뛰고, 새로 들어간 줄만 돌려받음
          prefer: "resolution=ignore-duplicates,return=representation",
        });
        added += ((await res.json()) as unknown[]).length;
      }
      return { added };
    },

    async insertOne(item) {
      const res = await call(`${TABLE}?select=${COLUMNS}`, {
        method: "POST",
        body: toSupabase(item),
        prefer: "return=representation",
      });
      return fromSupabase(((await res.json()) as SupabaseEvent[])[0]);
    },

    async update(id, item) {
      const res = await call(`${TABLE}?id=eq.${encodeURIComponent(id)}&select=${COLUMNS}`, {
        method: "PATCH",
        body: toSupabase(item),
        prefer: "return=representation",
      });
      const rows = (await res.json()) as SupabaseEvent[];
      return rows[0] ? fromSupabase(rows[0]) : null;
    },

    async remove(id) {
      await call(`${TABLE}?id=eq.${encodeURIComponent(id)}`, { method: "DELETE" });
    },
  };
}

export function getStore(): Store {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  return url && key ? supabaseStore(url, key) : fileStore;
}
