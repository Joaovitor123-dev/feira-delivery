alter table public.stores
  add column if not exists pix_fee_percent numeric(5, 2) not null default 0
    check (pix_fee_percent between 0 and 100),
  add column if not exists cash_fee_percent numeric(5, 2) not null default 0
    check (cash_fee_percent between 0 and 100),
  add column if not exists card_fee_percent numeric(5, 2) not null default 0
    check (card_fee_percent between 0 and 100),
  add column if not exists delivery_cost numeric(10, 2) not null default 0
    check (delivery_cost >= 0);

alter table public.products
  add column if not exists cost_price numeric(10, 2)
    check (cost_price is null or cost_price >= 0);

alter table public.order_items
  add column if not exists unit_cost numeric(10, 2)
    check (unit_cost is null or unit_cost >= 0);

alter table public.orders
  add column if not exists paid_at timestamptz,
  add column if not exists payment_due_date date;

update public.orders
set payment_due_date = (created_at at time zone 'America/Sao_Paulo')::date
where payment_due_date is null;

alter table public.orders
  alter column payment_due_date set default current_date;

alter table public.expenses
  add column if not exists due_date date,
  add column if not exists status text,
  add column if not exists paid_at timestamptz,
  add column if not exists archived_at timestamptz,
  add column if not exists finance_revision integer not null default 0;

update public.expenses
set due_date = coalesce(due_date, date),
    status = coalesce(status, 'paid'),
    paid_at = coalesce(paid_at, (date::timestamp at time zone 'America/Sao_Paulo'));

alter table public.expenses
  alter column status set default 'pending',
  alter column status set not null,
  alter column due_date set not null,
  drop constraint if exists expenses_category_check,
  drop constraint if exists expenses_status_check,
  add constraint expenses_category_check check (length(btrim(category)) between 1 and 60),
  add constraint expenses_status_check check (status in ('paid', 'pending'));

create table if not exists public.financial_transactions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  kind text not null check (kind in ('income', 'expense', 'adjustment')),
  source text not null check (source in ('order', 'expense', 'manual')),
  source_id uuid,
  description text not null check (length(btrim(description)) between 1 and 200),
  amount numeric(12, 2) not null check (amount <> 0),
  occurred_on date not null,
  payment_method text,
  idempotency_key text not null unique,
  reverses_id uuid references public.financial_transactions(id),
  created_at timestamptz not null default now()
);

create index if not exists financial_transactions_store_date_idx
  on public.financial_transactions (store_id, occurred_on desc);
create index if not exists financial_transactions_source_idx
  on public.financial_transactions (source, source_id);

alter table public.financial_transactions enable row level security;
revoke all on public.financial_transactions from anon, authenticated;
grant select on public.financial_transactions to authenticated;

create policy "Store owners can read their financial transactions"
  on public.financial_transactions for select to authenticated
  using (exists (
    select 1 from public.stores s
    where s.id = financial_transactions.store_id and s.owner_id = (select auth.uid())
  ));

drop policy if exists "Store owners can manage expenses" on public.expenses;
revoke all on public.expenses from anon, authenticated;
grant select on public.expenses to authenticated;
create policy "Store owners can read their expenses"
  on public.expenses for select to authenticated
  using (exists (
    select 1 from public.stores s
    where s.id = expenses.store_id and s.owner_id = (select auth.uid())
  ));

create or replace function public.snapshot_order_item_cost()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.product_id is not null then
    select p.cost_price into new.unit_cost
    from public.products p
    join public.orders o on o.store_id = p.store_id
    where o.id = new.order_id and p.id = new.product_id;
  end if;
  return new;
end;
$$;

drop trigger if exists snapshot_order_item_cost on public.order_items;
create trigger snapshot_order_item_cost
  before insert on public.order_items
  for each row execute function public.snapshot_order_item_cost();

create or replace function public.guard_order_payment_timestamp()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.paid_at is distinct from old.paid_at
    and coalesce(current_setting('app.finance_payment_rpc', true), '') <> 'confirmed' then
    raise exception 'Payment status must be changed through the finance RPC.'
      using errcode = '42501';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_order_payment_timestamp on public.orders;
create trigger guard_order_payment_timestamp
  before update of paid_at on public.orders
  for each row execute function public.guard_order_payment_timestamp();

create or replace function public.sync_order_financial_transactions()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_fee_percent numeric(5, 2);
  v_fee numeric(12, 2);
  v_cost numeric(12, 2);
  v_delivery_cost numeric(12, 2);
  v_all_costs_known boolean;
  v_transaction record;
  v_should_reverse boolean := false;
  v_source_order_id uuid;
begin
  if tg_op = 'UPDATE' then
    if old.paid_at is null and new.paid_at is not null then
      if new.status = 'Cancelado' then
        raise exception 'A cancelled order cannot be marked as paid.' using errcode = '22023';
      end if;

      insert into public.financial_transactions (
        store_id, kind, source, source_id, description, amount,
        occurred_on, payment_method, idempotency_key
      ) values (
        new.store_id, 'income', 'order', new.id, 'Recebimento do pedido ' || new.display_id,
        new.total, (new.paid_at at time zone 'America/Sao_Paulo')::date,
        new.payment, 'order:' || new.id::text || ':revenue'
      ) on conflict (idempotency_key) do nothing;

      select count(*) > 0 and count(*) = count(oi.unit_cost),
             coalesce(sum(oi.quantity * oi.unit_cost), 0)
        into v_all_costs_known, v_cost
      from public.order_items oi
      where oi.order_id = new.id;
      if v_all_costs_known and v_cost > 0 then
        insert into public.financial_transactions (
          store_id, kind, source, source_id, description, amount,
          occurred_on, payment_method, idempotency_key
        ) values (
          new.store_id, 'expense', 'order', new.id, 'Custo dos produtos do pedido ' || new.display_id,
          -v_cost, (new.paid_at at time zone 'America/Sao_Paulo')::date,
          new.payment, 'order:' || new.id::text || ':cost-of-goods'
        ) on conflict (idempotency_key) do nothing;
      end if;

      select case new.payment
        when 'Pix' then s.pix_fee_percent
        when 'Dinheiro na entrega/retirada' then s.cash_fee_percent
        else s.card_fee_percent
      end, s.delivery_cost
        into v_fee_percent, v_delivery_cost
      from public.stores s where s.id = new.store_id;

      v_fee := round(new.total * coalesce(v_fee_percent, 0) / 100, 2);
      if v_fee > 0 then
        insert into public.financial_transactions (
          store_id, kind, source, source_id, description, amount,
          occurred_on, payment_method, idempotency_key
        ) values (
          new.store_id, 'expense', 'order', new.id, 'Taxa de pagamento do pedido ' || new.display_id,
          -v_fee, (new.paid_at at time zone 'America/Sao_Paulo')::date,
          new.payment, 'order:' || new.id::text || ':payment-fee'
        ) on conflict (idempotency_key) do nothing;
      end if;

      if new.fulfillment = 'Entrega' and coalesce(v_delivery_cost, 0) > 0 then
        insert into public.financial_transactions (
          store_id, kind, source, source_id, description, amount,
          occurred_on, payment_method, idempotency_key
        ) values (
          new.store_id, 'expense', 'order', new.id, 'Custo de entrega do pedido ' || new.display_id,
          -v_delivery_cost, (new.paid_at at time zone 'America/Sao_Paulo')::date,
          new.payment, 'order:' || new.id::text || ':delivery-cost'
        ) on conflict (idempotency_key) do nothing;
      end if;
    end if;

    v_source_order_id := new.id;
    v_should_reverse := old.status <> 'Cancelado' and new.status = 'Cancelado';
  end if;

  if v_should_reverse then
    for v_transaction in
      select ft.*
      from public.financial_transactions ft
      where ft.source = 'order'
        and ft.source_id = v_source_order_id
        and ft.reverses_id is null
        and not exists (
          select 1 from public.financial_transactions reversal
          where reversal.reverses_id = ft.id
        )
    loop
      insert into public.financial_transactions (
        store_id, kind, source, source_id, description, amount,
        occurred_on, payment_method, idempotency_key, reverses_id
      ) values (
        v_transaction.store_id, 'adjustment', 'order', v_transaction.source_id,
        'Estorno: ' || v_transaction.description, -v_transaction.amount,
        current_date,
        v_transaction.payment_method,
        'order:' || v_source_order_id::text || ':reversal:' || v_transaction.id::text,
        v_transaction.id
      ) on conflict (idempotency_key) do nothing;
    end loop;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_order_financial_transactions on public.orders;
create trigger sync_order_financial_transactions
  after update of paid_at, status on public.orders
  for each row execute function public.sync_order_financial_transactions();

create or replace function public.bump_expense_finance_revision()
returns trigger
language plpgsql
set search_path = pg_catalog, public, pg_temp
as $$
begin
  if new.status = 'paid' and old.status <> 'paid' then
    new.paid_at := now();
  elsif new.status = 'pending' then
    new.paid_at := null;
  end if;
  if row(new.amount, new.date, new.due_date, new.category, new.status, new.archived_at)
    is distinct from row(old.amount, old.date, old.due_date, old.category, old.status, old.archived_at) then
    new.finance_revision := old.finance_revision + 1;
  end if;
  return new;
end;
$$;

drop trigger if exists bump_expense_finance_revision on public.expenses;
create trigger bump_expense_finance_revision
  before update on public.expenses
  for each row execute function public.bump_expense_finance_revision();

create or replace function public.sync_expense_financial_transactions()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_transaction record;
  v_should_record boolean := false;
begin
  if tg_op = 'INSERT' then
    v_should_record := new.status = 'paid' and new.archived_at is null;
  else
    if row(new.amount, new.date, new.due_date, new.category, new.status, new.archived_at)
      is distinct from row(old.amount, old.date, old.due_date, old.category, old.status, old.archived_at) then
      for v_transaction in
        select ft.*
        from public.financial_transactions ft
        where ft.source = 'expense' and ft.source_id = old.id
          and ft.reverses_id is null
          and not exists (
            select 1 from public.financial_transactions reversal
            where reversal.reverses_id = ft.id
          )
      loop
        insert into public.financial_transactions (
          store_id, kind, source, source_id, description, amount,
          occurred_on, payment_method, idempotency_key, reverses_id
        ) values (
          v_transaction.store_id, 'adjustment', 'expense', v_transaction.source_id,
          'Estorno: ' || v_transaction.description, -v_transaction.amount,
          current_date, null,
          'expense:' || old.id::text || ':reversal:' || new.finance_revision::text || ':' || v_transaction.id::text,
          v_transaction.id
        ) on conflict (idempotency_key) do nothing;
      end loop;
    end if;
    v_should_record := new.status = 'paid' and new.archived_at is null
      and (old.status <> 'paid' or old.archived_at is not null
        or row(new.amount, new.date, new.category) is distinct from row(old.amount, old.date, old.category));
  end if;

  if v_should_record then
    insert into public.financial_transactions (
      store_id, kind, source, source_id, description, amount,
      occurred_on, payment_method, idempotency_key
    ) values (
      new.store_id, 'expense', 'expense', new.id, new.description, -new.amount,
      case when tg_op = 'INSERT'
        then (new.paid_at at time zone 'America/Sao_Paulo')::date
        else current_date
      end, null,
      'expense:' || new.id::text || ':' || new.finance_revision::text
    ) on conflict (idempotency_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists sync_expense_financial_transactions on public.expenses;
create trigger sync_expense_financial_transactions
  after insert or update on public.expenses
  for each row execute function public.sync_expense_financial_transactions();

insert into public.financial_transactions (
  store_id, kind, source, source_id, description, amount,
  occurred_on, payment_method, idempotency_key
)
select e.store_id, 'expense', 'expense', e.id, e.description, -e.amount,
       (e.paid_at at time zone 'America/Sao_Paulo')::date, null, 'expense:' || e.id::text || ':0'
from public.expenses e
where e.status = 'paid' and e.archived_at is null
on conflict (idempotency_key) do nothing;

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
  if not exists (select 1 from public.stores where id = p_store_id and owner_id = (select auth.uid())) then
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
  if not exists (select 1 from public.stores where id = p_store_id and owner_id = (select auth.uid())) then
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
  if not exists (select 1 from public.stores where id = p_store_id and owner_id = (select auth.uid())) then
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
  if not exists (select 1 from public.stores where id = p_store_id and owner_id = (select auth.uid())) then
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
  if not exists (select 1 from public.stores where id = p_store_id and owner_id = (select auth.uid())) then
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

revoke all on function public.save_finance_settings(uuid, numeric, numeric, numeric, numeric) from public, anon;
revoke all on function public.save_store_expense(uuid, uuid, text, numeric, date, date, text, text) from public, anon;
revoke all on function public.archive_store_expense(uuid, uuid) from public, anon;
revoke all on function public.confirm_order_payment(uuid, uuid) from public, anon;
revoke all on function public.add_manual_financial_movement(uuid, text, text, numeric, date, text) from public, anon;
grant execute on function public.save_finance_settings(uuid, numeric, numeric, numeric, numeric) to authenticated;
grant execute on function public.save_store_expense(uuid, uuid, text, numeric, date, date, text, text) to authenticated;
grant execute on function public.archive_store_expense(uuid, uuid) to authenticated;
grant execute on function public.confirm_order_payment(uuid, uuid) to authenticated;
grant execute on function public.add_manual_financial_movement(uuid, text, text, numeric, date, text) to authenticated;
