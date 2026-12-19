-- The app server holds the random token. Provision only its SHA-256 digest
-- in this unexposed schema, separately from versioned migrations.
create schema pos_private;
revoke all on schema pos_private from public;
grant usage on schema pos_private to anon;

create table pos_private.server_keys (
  digest text primary key check (length(digest) = 64)
);
grant select on pos_private.server_keys to anon;
create function pos_private.is_server() returns boolean
language sql stable security invoker set search_path = '' as $$
  select exists (
    select 1 from pos_private.server_keys
    where digest = encode(sha256(convert_to(
      current_setting('request.headers', true)::jsonb ->> 'x-pos-token', 'UTF8'
    )), 'hex')
  )
$$;
revoke execute on function pos_private.is_server() from public;
grant execute on function pos_private.is_server() to anon;

-- Each payment and table session is 1:1. Updating the order transitions both atomically.
create table public.pos_orders (
  id bigint generated always as identity primary key,
  table_number smallint not null check (table_number between 1 and 8),
  guest_count smallint not null check (guest_count between 1 and 12),
  selections jsonb not null check (jsonb_typeof(selections) = 'array' and jsonb_array_length(selections) = guest_count),
  status text not null default 'pending' check (status in ('pending','awaiting_cook','cooking','dining','departed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  cooking_started_at timestamptz,
  dining_started_at timestamptz,
  departed_at timestamptz
);
create unique index pos_one_active_table on public.pos_orders(table_number) where status <> 'departed';
create index pos_recent_payments on public.pos_orders(paid_at desc, id desc) where paid_at is not null;
alter table public.pos_orders enable row level security;
revoke all on public.pos_orders from public,anon,authenticated;
grant select, insert(table_number,guest_count,selections), update(guest_count,selections,status) on public.pos_orders to anon;
create policy pos_server_access on public.pos_orders for all to anon
  using ((select pos_private.is_server())) with check ((select pos_private.is_server()));

-- A single row sends invalidations without publishing order details.
create table public.pos_signal (
  id boolean primary key default true check (id),
  revision uuid not null default gen_random_uuid()
);
insert into public.pos_signal default values;
alter table public.pos_signal enable row level security;
revoke all on public.pos_signal from public,anon,authenticated;
grant select, update(revision) on public.pos_signal to anon;
create policy pos_listen on public.pos_signal for select to anon using (true);
create policy pos_notify on public.pos_signal for update to anon
  using ((select pos_private.is_server())) with check ((select pos_private.is_server()));
alter publication supabase_realtime add table public.pos_signal;

create function pos_private.update_order() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  if old.status = 'pending' and new.status = 'pending' then
    return new;
  end if;
  if new.selections <> old.selections or new.guest_count <> old.guest_count then
    raise exception 'Only pending orders can be edited';
  end if;
  case
    when old.status = 'pending' and new.status = 'awaiting_cook' then new.paid_at := new.updated_at;
    when old.status = 'awaiting_cook' and new.status = 'cooking' then new.cooking_started_at := new.updated_at;
    when old.status = 'cooking' and new.status = 'dining' then new.dining_started_at := new.updated_at;
    when old.status = 'dining' and new.status = 'departed' then new.departed_at := new.updated_at;
    else raise exception 'Invalid order transition';
  end case;
  return new;
end
$$;
create trigger pos_transition before update on public.pos_orders
  for each row execute function pos_private.update_order();

create function pos_private.notify_clients() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  update public.pos_signal set revision = gen_random_uuid() where id;
  return null;
end
$$;
create trigger pos_changed after insert or update on public.pos_orders
  for each row execute function pos_private.notify_clients();

create function public.pos_state() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not pos_private.is_server() then
    raise insufficient_privilege;
  end if;
  return (
    with active as (
      select * from public.pos_orders where status <> 'departed' order by table_number
    ), recent as (
      select * from public.pos_orders where paid_at is not null order by paid_at desc, id desc limit 30
    ), durations as (
      select extract(epoch from dining_started_at - paid_at) as wait,
             extract(epoch from dining_started_at - cooking_started_at) as cook,
             extract(epoch from departed_at - paid_at) as stay
      from public.pos_orders where paid_at is not null
    )
    select jsonb_build_object(
      'active', coalesce((select jsonb_agg(active) from active), '[]'),
      'history', coalesce((select jsonb_agg(recent) from recent), '[]'),
      'metrics', jsonb_build_object(
        'waitToComplete', jsonb_build_object('averageSeconds', round(avg(wait)), 'count', count(wait)),
        'cookingToComplete', jsonb_build_object('averageSeconds', round(avg(cook)), 'count', count(cook)),
        'waitToDeparture', jsonb_build_object('averageSeconds', round(avg(stay)), 'count', count(stay))
      )
    ) from durations
  );
end
$$;
revoke execute on function public.pos_state() from public, anon, authenticated;
grant execute on function public.pos_state() to anon;
