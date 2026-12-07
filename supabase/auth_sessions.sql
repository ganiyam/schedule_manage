create table if not exists public.work_auth_sessions (
  id uuid primary key,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);

create index if not exists work_auth_sessions_expires_at_idx
  on public.work_auth_sessions (expires_at);

alter table public.work_auth_sessions enable row level security;

revoke all on table public.work_auth_sessions from anon, authenticated;
grant all on table public.work_auth_sessions to service_role;

notify pgrst, 'reload schema';
