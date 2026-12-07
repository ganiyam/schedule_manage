import { NextResponse } from "next/server";
import { DuplicateError, NewEvent, getStore } from "@/store";

export const dynamic = "force-dynamic";

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function str(v: unknown, max: number) {
  return String(v ?? "").trim().slice(0, max);
}

function clean(body: unknown): NewEvent | null {
  const b = (body ?? {}) as Record<string, unknown>;
  const date = str(b.date, 10);
  const place = str(b.place, 60);
  const workers = str(b.workers, 200);
  const items = str(b.items, 120);
  const rawAmount = b.amountManwon;
  const amountManwon =
    rawAmount === undefined || rawAmount === null || rawAmount === ""
      ? 0
      : Number(rawAmount);
  const boss = str(b.boss, 40);
  const memo = str(b.memo, 200);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  if (
    !Number.isSafeInteger(amountManwon) ||
    amountManwon < 0 ||
    amountManwon > 2147483647
  ) {
    return null;
  }
  if (!place && !workers && !boss) return null;
  return { date, place, workers, items, amountManwon, boss, memo };
}

const keyOf = (e: NewEvent) => [e.date, e.place, e.workers, e.items, e.boss].join("|");

function fail(e: unknown) {
  if (e instanceof DuplicateError) {
    return NextResponse.json({ error: "같은 내용이 이미 있어요" }, { status: 409 });
  }
  console.error(e);
  return NextResponse.json(
    {
      error:
        "저장소에 연결하지 못했어요. Supabase 환경변수와 work_events 표를 확인해주세요.",
    },
    { status: 500 }
  );
}

export async function GET() {
  try {
    return NextResponse.json(await getStore().list());
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);

  // 여러 줄 한 번에 등록 (카톡 붙여넣기)
  if (Array.isArray(body)) {
    const seen = new Set<string>();
    const valid: NewEvent[] = [];
    for (const raw of body) {
      const c = clean(raw);
      if (!c) continue;
      const k = keyOf(c);
      if (seen.has(k)) continue;
      seen.add(k);
      valid.push(c);
    }
    try {
      const { added } = await getStore().insertMany(valid);
      return NextResponse.json({ added, skipped: body.length - added }, { status: 201 });
    } catch (e) {
      return fail(e);
    }
  }

  const data = clean(body);
  if (!data) {
    return NextResponse.json(
      { error: "날짜·금액을 확인하고, 현장/작업자/사장님 중 하나는 적어주세요" },
      { status: 400 }
    );
  }
  try {
    return NextResponse.json(await getStore().insertOne(data), { status: 201 });
  } catch (e) {
    return fail(e);
  }
}

export async function PUT(req: Request) {
  const body = await req.json().catch(() => null);
  const data = clean(body);
  const id = String(body?.id ?? "");
  if (!data || !ID.test(id)) {
    return NextResponse.json({ error: "잘못된 요청이에요" }, { status: 400 });
  }
  try {
    const updated = await getStore().update(id, data);
    if (!updated) return NextResponse.json({ error: "없는 기록이에요" }, { status: 404 });
    return NextResponse.json(updated);
  } catch (e) {
    return fail(e);
  }
}

export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!ID.test(id)) return NextResponse.json({ error: "잘못된 요청이에요" }, { status: 400 });
  try {
    await getStore().remove(id);
    return NextResponse.json({ ok: true });
  } catch (e) {
    return fail(e);
  }
}
