create table if not exists public.work_events (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  place text not null default '',
  workers text not null default '',
  items text not null default '',
  amount_manwon integer not null default 0,
  boss text not null default '',
  memo text not null default '',
  created_at timestamptz not null default now()
);

alter table public.work_events
  add column if not exists amount_manwon integer not null default 0;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'work_events_amount_manwon_nonnegative'
      and conrelid = 'public.work_events'::regclass
  ) then
    alter table public.work_events
      add constraint work_events_amount_manwon_nonnegative
      check (amount_manwon >= 0);
  end if;
end;
$$;

create unique index if not exists work_events_dedupe_key
  on public.work_events (date, place, workers, items, boss);

create index if not exists work_events_date_created_at_idx
  on public.work_events (date desc, created_at desc, id asc);

alter table public.work_events enable row level security;

revoke all on table public.work_events from anon, authenticated;
grant all on table public.work_events to service_role;

notify pgrst, 'reload schema';
