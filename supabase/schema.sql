create table if not exists public.work_events (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  place text not null default '',
  workers text not null default '',
  items text not null default '',
  boss text not null default '',
  memo text not null default '',
  created_at timestamptz not null default now()
);

create unique index if not exists work_events_dedupe_key
  on public.work_events (date, place, workers, items, boss);

create index if not exists work_events_date_created_at_idx
  on public.work_events (date desc, created_at desc, id asc);

alter table public.work_events enable row level security;

revoke all on table public.work_events from anon, authenticated;
grant all on table public.work_events to service_role;

notify pgrst, 'reload schema';
