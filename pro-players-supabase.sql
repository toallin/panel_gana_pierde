create table if not exists public.pro_players_state (
  id integer primary key check (id = 1),
  players jsonb not null default '[]'::jsonb
);

insert into public.pro_players_state (id, players)
values (1, '[]'::jsonb)
on conflict (id) do nothing;

alter table public.pro_players_state enable row level security;

grant usage on schema public to anon, authenticated;
grant select on table public.pro_players_state to anon, authenticated;
grant update on table public.pro_players_state to authenticated;

drop policy if exists pro_players_state_public_read on public.pro_players_state;
create policy pro_players_state_public_read
on public.pro_players_state
for select
to anon, authenticated
using (true);

drop policy if exists pro_players_state_authenticated_update on public.pro_players_state;
create policy pro_players_state_authenticated_update
on public.pro_players_state
for update
to authenticated
using (true)
with check (true);

do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'pro_players_state'
  ) then
    alter publication supabase_realtime add table public.pro_players_state;
  end if;
end
$$;
