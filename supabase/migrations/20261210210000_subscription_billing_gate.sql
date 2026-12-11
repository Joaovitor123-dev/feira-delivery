create table if not exists public.owner_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  mp_preapproval_id text unique,
  status text not null default 'pending'
    check (status in ('pending', 'authorized', 'paused', 'cancelled', 'rejected', 'expired')),
  last_payment_status text,
  checkout_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists owner_subscriptions_owner_created_idx
  on public.owner_subscriptions (owner_id, created_at desc);

alter table public.owner_subscriptions enable row level security;
revoke all on public.owner_subscriptions from anon, authenticated;
grant select (owner_id, status, last_payment_status, created_at)
  on public.owner_subscriptions to authenticated;

create policy "Owners can read their subscription status"
  on public.owner_subscriptions for select to authenticated
  using (owner_id = (select auth.uid()));

create or replace function public.has_active_owner_subscription()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
  select exists (
    select 1
    from public.owner_subscriptions subscription
    where subscription.owner_id = (select auth.uid())
      and subscription.status = 'authorized'
      and (
        subscription.last_payment_status is null
        or subscription.last_payment_status = 'approved'
      )
  );
$$;

revoke all on function public.has_active_owner_subscription() from public, anon;
grant execute on function public.has_active_owner_subscription() to authenticated;

drop policy if exists "Store owners can read their stores" on public.stores;
create policy "Store owners can read their stores"
  on public.stores for select to authenticated
  using (
    owner_id = (select auth.uid())
    and (select public.has_active_owner_subscription())
  );

drop policy if exists "Store owners can update their stores" on public.stores;
create policy "Store owners can update their stores"
  on public.stores for update to authenticated
  using (
    owner_id = (select auth.uid())
    and (select public.has_active_owner_subscription())
  )
  with check (
    owner_id = (select auth.uid())
    and (select public.has_active_owner_subscription())
  );

drop policy if exists "Store owners can create their store" on public.stores;
create policy "Store owners can create their store"
  on public.stores for insert to authenticated
  with check (
    owner_id = (select auth.uid())
    and (select public.has_active_owner_subscription())
  );

drop policy if exists "Store owners can manage products" on public.products;
create policy "Store owners can manage products"
  on public.products for all to authenticated
  using (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = products.store_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = products.store_id and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Store owners can manage offers" on public.offers;
create policy "Store owners can manage offers"
  on public.offers for all to authenticated
  using (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = offers.store_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = offers.store_id and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Store owners can manage orders" on public.orders;
create policy "Store owners can manage orders"
  on public.orders for all to authenticated
  using (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = orders.store_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = orders.store_id and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Store owners can manage order items" on public.order_items;
create policy "Store owners can manage order items"
  on public.order_items for all to authenticated
  using (
    (select public.has_active_owner_subscription())
    and exists (
      select 1
      from public.orders o
      join public.stores s on s.id = o.store_id
      where o.id = order_items.order_id and s.owner_id = (select auth.uid())
    )
  )
  with check (
    (select public.has_active_owner_subscription())
    and exists (
      select 1
      from public.orders o
      join public.stores s on s.id = o.store_id
      where o.id = order_items.order_id and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Store owners can manage expenses" on public.expenses;
drop policy if exists "Store owners can read their expenses" on public.expenses;
create policy "Store owners can read their expenses"
  on public.expenses for select to authenticated
  using (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = expenses.store_id and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Store owners can read their financial transactions" on public.financial_transactions;
create policy "Store owners can read their financial transactions"
  on public.financial_transactions for select to authenticated
  using (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = financial_transactions.store_id and s.owner_id = (select auth.uid())
    )
  );

drop policy if exists "Store owners can read their cleared financial movements" on public.financial_transaction_clears;
create policy "Store owners can read their cleared financial movements"
  on public.financial_transaction_clears for select to authenticated
  using (
    (select public.has_active_owner_subscription())
    and exists (
      select 1 from public.stores s
      where s.id = financial_transaction_clears.store_id
        and s.owner_id = (select auth.uid())
    )
  );

create or replace function public.save_finance_settings(
  p_store_id uuid,
  p_pix_fee_percent numeric,
  p_cash_fee_percent numeric,
  p_card_fee_percent numeric,
  p_delivery_cost numeric
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not public.has_active_owner_subscription()
    or not exists (
      select 1 from public.stores
      where id = p_store_id and owner_id = (select auth.uid())
    ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;
  if p_pix_fee_percent not between 0 and 100
    or p_cash_fee_percent not between 0 and 100
    or p_card_fee_percent not between 0 and 100
    or p_delivery_cost < 0 then
    raise exception 'Invalid finance settings.' using errcode = '22023';
  end if;

  update public.stores
  set pix_fee_percent = p_pix_fee_percent,
      cash_fee_percent = p_cash_fee_percent,
      card_fee_percent = p_card_fee_percent,
      delivery_cost = p_delivery_cost
  where id = p_store_id;
end;
$$;

create or replace function public.save_store_expense(
  p_store_id uuid,
  p_expense_id uuid,
  p_description text,
  p_amount numeric,
  p_date date,
  p_due_date date,
  p_category text,
  p_status text
)
returns public.expenses
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_expense public.expenses%rowtype;
begin
  if not public.has_active_owner_subscription()
    or not exists (
      select 1 from public.stores
      where id = p_store_id and owner_id = (select auth.uid())
    ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;
  if p_description is null or length(btrim(p_description)) not between 1 and 200
    or p_amount is null or p_amount <= 0 or p_amount > 99999999.99
    or p_date is null or p_due_date is null
    or p_category is null or length(btrim(p_category)) not between 1 and 60
    or p_status not in ('paid', 'pending') then
    raise exception 'Invalid expense.' using errcode = '22023';
  end if;

  if p_expense_id is null then
    insert into public.expenses (store_id, description, amount, date, due_date, category, status)
    values (p_store_id, btrim(p_description), p_amount, p_date, p_due_date, btrim(p_category), p_status)
    returning * into v_expense;
  else
    update public.expenses
    set description = btrim(p_description), amount = p_amount, date = p_date,
        due_date = p_due_date, category = btrim(p_category), status = p_status,
        archived_at = null
    where id = p_expense_id and store_id = p_store_id
    returning * into v_expense;
    if not found then
      raise exception 'Expense not found.' using errcode = 'P0002';
    end if;
  end if;
  return v_expense;
end;
$$;

create or replace function public.archive_store_expense(p_store_id uuid, p_expense_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if not public.has_active_owner_subscription()
    or not exists (
      select 1 from public.stores
      where id = p_store_id and owner_id = (select auth.uid())
    ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;
  update public.expenses set archived_at = now()
  where id = p_expense_id and store_id = p_store_id and archived_at is null;
  if not found then
    raise exception 'Expense not found.' using errcode = 'P0002';
  end if;
end;
$$;

create or replace function public.confirm_order_payment(p_store_id uuid, p_order_id uuid)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_updated boolean;
begin
  if not public.has_active_owner_subscription()
    or not exists (
      select 1 from public.stores
      where id = p_store_id and owner_id = (select auth.uid())
    ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;

  perform set_config('app.finance_payment_rpc', 'confirmed', true);
  update public.orders set paid_at = now()
  where id = p_order_id and store_id = p_store_id
    and paid_at is null and status <> 'Cancelado';
  v_updated := found;
  return v_updated;
end;
$$;

create or replace function public.add_manual_financial_movement(
  p_store_id uuid,
  p_kind text,
  p_description text,
  p_amount numeric,
  p_occurred_on date,
  p_payment_method text
)
returns public.financial_transactions
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_transaction public.financial_transactions%rowtype;
  v_amount numeric(12, 2);
begin
  if not public.has_active_owner_subscription()
    or not exists (
      select 1 from public.stores
      where id = p_store_id and owner_id = (select auth.uid())
    ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;
  if p_kind not in ('income', 'expense')
    or p_description is null or length(btrim(p_description)) not between 1 and 200
    or p_amount is null or p_amount <= 0 or p_amount > 9999999999.99
    or p_occurred_on is null
    or p_payment_method is null or length(btrim(p_payment_method)) not between 1 and 60 then
    raise exception 'Invalid financial movement.' using errcode = '22023';
  end if;
  v_amount := case when p_kind = 'income' then p_amount else -p_amount end;
  insert into public.financial_transactions (
    store_id, kind, source, description, amount, occurred_on, payment_method, idempotency_key
  ) values (
    p_store_id, p_kind, 'manual', btrim(p_description), v_amount, p_occurred_on,
    btrim(p_payment_method), 'manual:' || gen_random_uuid()::text
  ) returning * into v_transaction;
  return v_transaction;
end;
$$;

create or replace function public.clear_manual_financial_transactions(p_store_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_cleared_count integer;
begin
  if not public.has_active_owner_subscription()
    or not exists (
      select 1 from public.stores
      where id = p_store_id and owner_id = (select auth.uid())
    ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;

  insert into public.financial_transaction_clears (store_id, transaction_id, cleared_by)
  select p_store_id, ft.id, (select auth.uid())
  from public.financial_transactions ft
  where ft.store_id = p_store_id
    and ft.source = 'manual'
    and not exists (
      select 1
      from public.financial_transaction_clears existing
      where existing.transaction_id = ft.id
    )
  on conflict (transaction_id) do nothing;

  get diagnostics v_cleared_count = row_count;
  return v_cleared_count;
end;
$$;
