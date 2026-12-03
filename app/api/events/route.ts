import { promises as fs } from "fs";
import path from "path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

const FILE = path.join(process.cwd(), "data", "events.json");

type EventItem = {
  id: string;
  date: string; // YYYY-MM-DD
  place: string; // 현장 (예: 평택, 군포)
  workers: string; // 작업자 (쉼표로 구분)
  items: string; // 항목 (예: 기계1 식대6 경비3)
  boss: string; // 누구 사장님/형님 꺼
  memo: string;
};

async function readAll(): Promise<EventItem[]> {
  try {
    const raw = await fs.readFile(FILE, "utf-8");
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

async function writeAll(items: EventItem[]) {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(items, null, 2), "utf-8");
}

function str(v: unknown, max: number) {
  return String(v ?? "").trim().slice(0, max);
}

function clean(body: unknown): Omit<EventItem, "id"> | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const date = str(b.date, 10);
  const place = str(b.place, 60);
  const workers = str(b.workers, 200);
  const items = str(b.items, 120);
  const boss = str(b.boss, 40);
  const memo = str(b.memo, 200);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (!place && !workers && !boss) return null;
  return { date, place, workers, items, boss, memo };
}

const keyOf = (e: Omit<EventItem, "id">) =>
  [e.date, e.place, e.workers, e.items, e.boss].join("|");

export async function GET() {
  return NextResponse.json(await readAll());
}

export async function POST(req: Request) {
  const body = await req.json();

  // 여러 줄 한 번에 등록 (카톡 붙여넣기)
  if (Array.isArray(body)) {
    const all = await readAll();
    const seen = new Set(all.map(keyOf));
    let added = 0;
    let skipped = 0;
    for (const raw of body) {
      const c = clean(raw);
      if (!c || seen.has(keyOf(c))) {
        skipped++;
        continue;
      }
      seen.add(keyOf(c));
      all.push({ id: crypto.randomUUID(), ...c });
      added++;
    }
    await writeAll(all);
    return NextResponse.json({ added, skipped }, { status: 201 });
  }

  const data = clean(body);
  if (!data) {
    return NextResponse.json({ error: "날짜와, 현장/작업자/사장님 중 하나는 적어주세요" }, { status: 400 });
  }
  const items = await readAll();
  const item: EventItem = { id: crypto.randomUUID(), ...data };
  items.push(item);
  await writeAll(items);
  return NextResponse.json(item, { status: 201 });
}

export async function PUT(req: Request) {
  const body = await req.json();
  const data = clean(body);
  if (!data || !body?.id) {
    return NextResponse.json({ error: "잘못된 요청이에요" }, { status: 400 });
  }
  const items = await readAll();
  const idx = items.findIndex((i) => i.id === body.id);
  if (idx < 0) return NextResponse.json({ error: "없는 일정이에요" }, { status: 404 });
  items[idx] = { id: body.id, ...data };
  await writeAll(items);
  return NextResponse.json(items[idx]);
}

export async function DELETE(req: Request) {
  const { searchParams } = new URL(req.url);
  const id = searchParams.get("id");
  if (!id) return NextResponse.json({ error: "id 필요" }, { status: 400 });
  const items = (await readAll()).filter((i) => i.id !== id);
  await writeAll(items);
  return NextResponse.json({ ok: true });
}
