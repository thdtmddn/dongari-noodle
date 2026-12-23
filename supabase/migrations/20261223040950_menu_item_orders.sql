-- Individual menu items created once an order is paid, enabling per-menu kitchen actions.
create table public.pos_order_items (
  id bigint generated always as identity primary key,
  order_id bigint not null references public.pos_orders(id) on delete cascade,
  item_index smallint not null check (item_index between 0 and 11),
  ramen text not null check (ramen in ('yeol', 'sesame')),
  topping text not null check (topping in ('none', 'green-onion', 'cheese', 'rice-cake')),
  status text not null default 'awaiting_cook'
    check (status in ('awaiting_cook', 'cooking', 'completed')),
  cooking_started_at timestamptz,
  completed_at timestamptz,
  updated_at timestamptz not null default clock_timestamp(),
  unique (order_id, item_index)
);

create index pos_active_order_items
  on public.pos_order_items(order_id, item_index)
  where status <> 'completed';

-- Backfill existing paid/active/departed orders so historical stats and active state stay consistent.
insert into public.pos_order_items (
  order_id,
  item_index,
  ramen,
  topping,
  status,
  cooking_started_at,
  completed_at,
  updated_at
)
select
  o.id,
  (items.idx - 1)::smallint,
  items.elem ->> 'ramen',
  items.elem ->> 'topping',
  case
    when o.status = 'awaiting_cook' then 'awaiting_cook'
    when o.status = 'cooking' then 'cooking'
    else 'completed'
  end,
  case
    when o.status in ('cooking', 'dining', 'departed') then o.cooking_started_at
    else null
  end,
  case
    when o.status in ('dining', 'departed') then o.dining_started_at
    else null
  end,
  coalesce(o.dining_started_at, o.cooking_started_at, o.paid_at, o.updated_at)
from public.pos_orders o
cross join lateral jsonb_array_elements(o.selections) with ordinality as items(elem, idx)
where o.status <> 'pending'
order by o.id, items.idx;

alter table public.pos_order_items enable row level security;
revoke all on public.pos_order_items from public, anon, authenticated;
grant select, insert(order_id, item_index, ramen, topping), update(status) on public.pos_order_items to anon;

create policy pos_items_server_access on public.pos_order_items for all to anon
  using ((select pos_private.is_server()))
  with check ((select pos_private.is_server()));

-- Enforce item-level preconditions on table-level cooking/dining transitions.
create or replace function pos_private.update_order() returns trigger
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
    when old.status = 'pending' and new.status = 'awaiting_cook' then
      new.paid_at := new.updated_at;
    when old.status = 'awaiting_cook' and new.status = 'cooking' then
      if not exists (
        select 1 from public.pos_order_items
        where order_id = new.id and status in ('cooking', 'completed')
      ) then
        raise exception 'Cannot start order cooking before an item starts';
      end if;
      new.cooking_started_at := coalesce(old.cooking_started_at, new.updated_at);
    when old.status = 'cooking' and new.status = 'dining' then
      if not exists (
        select 1 from public.pos_order_items where order_id = new.id
      ) or exists (
        select 1 from public.pos_order_items
        where order_id = new.id and status <> 'completed'
      ) then
        raise exception 'All order items must be completed before dining';
      end if;
      new.dining_started_at := new.updated_at;
    when old.status = 'dining' and new.status = 'departed' then
      new.departed_at := new.updated_at;
    else
      raise exception 'Invalid order transition';
  end case;
  return new;
end
$$;

-- Expand paid order selections into individual menu items before signaling Realtime.
create or replace function pos_private.create_order_items() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  insert into public.pos_order_items (order_id, item_index, ramen, topping)
  select
    new.id,
    (items.idx - 1)::smallint,
    items.elem ->> 'ramen',
    items.elem ->> 'topping'
  from jsonb_array_elements(new.selections) with ordinality as items(elem, idx)
  order by items.idx;
  return null;
end
$$;
revoke execute on function pos_private.create_order_items() from public;
grant execute on function pos_private.create_order_items() to anon;

create trigger pos_01_create_items after update on public.pos_orders
  for each row
  when (old.status = 'pending' and new.status = 'awaiting_cook')
  execute function pos_private.create_order_items();

-- Validate per-item transitions and record timestamps.
create or replace function pos_private.update_order_item() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if new.order_id <> old.order_id
    or new.item_index <> old.item_index
    or new.ramen <> old.ramen
    or new.topping <> old.topping then
    raise exception 'Order item attributes cannot be edited';
  end if;
  new.updated_at := clock_timestamp();
  case
    when old.status = 'awaiting_cook' and new.status = 'cooking' then
      new.cooking_started_at := new.updated_at;
    when old.status = 'cooking' and new.status = 'completed' then
      new.completed_at := new.updated_at;
    else
      raise exception 'Invalid order item transition';
  end case;
  return new;
end
$$;
revoke execute on function pos_private.update_order_item() from public;
grant execute on function pos_private.update_order_item() to anon;

create trigger pos_item_transition before update on public.pos_order_items
  for each row execute function pos_private.update_order_item();

-- Serialize concurrent item transitions per parent order and sync parent table status + Realtime signal.
create or replace function pos_private.sync_order_from_items() returns trigger
language plpgsql security invoker set search_path = '' as $$
declare
  current_order_status text;
  all_completed boolean;
begin
  select status into current_order_status
  from public.pos_orders
  where id = new.order_id
  for no key update;

  select not exists (
    select 1
    from public.pos_order_items
    where order_id = new.order_id
      and status <> 'completed'
  ) into all_completed;

  if all_completed and current_order_status = 'cooking' then
    update public.pos_orders
    set status = 'dining'
    where id = new.order_id;
  elsif not all_completed and current_order_status = 'awaiting_cook' then
    update public.pos_orders
    set status = 'cooking'
    where id = new.order_id;
  else
    update public.pos_signal set revision = gen_random_uuid() where id;
  end if;

  return null;
end
$$;
revoke execute on function pos_private.sync_order_from_items() from public;
grant execute on function pos_private.sync_order_from_items() to anon;

create trigger pos_item_sync_order after update on public.pos_order_items
  for each row execute function pos_private.sync_order_from_items();

-- Return active orders with ordered per-item rows, recent 30 payments, and per-item cooking / per-table stay averages.
create or replace function public.pos_state() returns jsonb
language plpgsql stable security invoker set search_path = '' as $$
begin
  if not pos_private.is_server() then
    raise insufficient_privilege;
  end if;
  return (
    with active as (
      select
        o.*,
        coalesce((
          select jsonb_agg(i order by i.item_index)
          from public.pos_order_items i
          where i.order_id = o.id
        ), '[]'::jsonb) as items
      from public.pos_orders o
      where o.status <> 'departed'
      order by o.table_number
    ), recent as (
      select *
      from public.pos_orders
      where paid_at is not null
      order by paid_at desc, id desc
      limit 30
    ), item_durations as (
      select
        extract(epoch from i.completed_at - o.paid_at) as wait,
        extract(epoch from i.completed_at - i.cooking_started_at) as cook
      from public.pos_order_items i
      join public.pos_orders o on o.id = i.order_id
      where o.paid_at is not null
    ), stay_durations as (
      select extract(epoch from departed_at - paid_at) as stay
      from public.pos_orders
      where paid_at is not null
    )
    select jsonb_build_object(
      'active', coalesce((select jsonb_agg(active) from active), '[]'::jsonb),
      'history', coalesce((select jsonb_agg(recent) from recent), '[]'::jsonb),
      'metrics', jsonb_build_object(
        'waitToComplete', (
          select jsonb_build_object('averageSeconds', round(avg(wait)), 'count', count(wait))
          from item_durations
        ),
        'cookingToComplete', (
          select jsonb_build_object('averageSeconds', round(avg(cook)), 'count', count(cook))
          from item_durations
        ),
        'waitToDeparture', (
          select jsonb_build_object('averageSeconds', round(avg(stay)), 'count', count(stay))
          from stay_durations
        )
      )
    )
  );
end
$$;
revoke execute on function public.pos_state() from public, anon, authenticated;
grant execute on function public.pos_state() to anon;
