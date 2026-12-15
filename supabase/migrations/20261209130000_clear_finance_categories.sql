create or replace function public.clear_store_expenses(p_store_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_cleared_count integer;
begin
  if not exists (
    select 1 from public.stores
    where id = p_store_id and owner_id = (select auth.uid())
  ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;

  update public.expenses
  set archived_at = now()
  where store_id = p_store_id and archived_at is null;

  get diagnostics v_cleared_count = row_count;

  insert into public.financial_transaction_clears (store_id, transaction_id, cleared_by)
  select p_store_id, ft.id, (select auth.uid())
  from public.financial_transactions ft
  where ft.store_id = p_store_id
    and ft.source = 'expense'
    and not exists (
      select 1
      from public.financial_transaction_clears existing
      where existing.transaction_id = ft.id
    )
  on conflict (transaction_id) do nothing;

  return v_cleared_count;
end;
$$;

create or replace function public.clear_store_receipts(p_store_id uuid)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_cleared_count integer;
begin
  if not exists (
    select 1 from public.stores
    where id = p_store_id and owner_id = (select auth.uid())
  ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;

  perform set_config('app.finance_payment_rpc', 'confirmed', true);
  update public.orders
  set paid_at = null
  where store_id = p_store_id and paid_at is not null;

  get diagnostics v_cleared_count = row_count;

  insert into public.financial_transaction_clears (store_id, transaction_id, cleared_by)
  select p_store_id, ft.id, (select auth.uid())
  from public.financial_transactions ft
  where ft.store_id = p_store_id
    and ft.source = 'order'
    and not exists (
      select 1
      from public.financial_transaction_clears existing
      where existing.transaction_id = ft.id
    )
  on conflict (transaction_id) do nothing;

  return v_cleared_count;
end;
$$;

create or replace function public.clear_store_financial_result(p_store_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_expenses integer;
  v_receipts integer;
begin
  if not exists (
    select 1 from public.stores
    where id = p_store_id and owner_id = (select auth.uid())
  ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;

  update public.expenses
  set archived_at = now()
  where store_id = p_store_id and archived_at is null;
  get diagnostics v_expenses = row_count;

  perform set_config('app.finance_payment_rpc', 'confirmed', true);
  update public.orders
  set paid_at = null
  where store_id = p_store_id and paid_at is not null;
  get diagnostics v_receipts = row_count;

  insert into public.financial_transaction_clears (store_id, transaction_id, cleared_by)
  select p_store_id, ft.id, (select auth.uid())
  from public.financial_transactions ft
  where ft.store_id = p_store_id
    and ft.source in ('order', 'expense')
    and not exists (
      select 1
      from public.financial_transaction_clears existing
      where existing.transaction_id = ft.id
    )
  on conflict (transaction_id) do nothing;

  return jsonb_build_object('expenses', v_expenses, 'receipts', v_receipts);
end;
$$;

create or replace function public.clear_all_store_finances(p_store_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_expenses integer;
  v_receipts integer;
  v_movements integer;
begin
  if not exists (
    select 1 from public.stores
    where id = p_store_id and owner_id = (select auth.uid())
  ) then
    raise exception 'Store access denied.' using errcode = '42501';
  end if;

  update public.expenses
  set archived_at = now()
  where store_id = p_store_id and archived_at is null;
  get diagnostics v_expenses = row_count;

  perform set_config('app.finance_payment_rpc', 'confirmed', true);
  update public.orders
  set paid_at = null
  where store_id = p_store_id and paid_at is not null;
  get diagnostics v_receipts = row_count;

  insert into public.financial_transaction_clears (store_id, transaction_id, cleared_by)
  select p_store_id, ft.id, (select auth.uid())
  from public.financial_transactions ft
  where ft.store_id = p_store_id
    and not exists (
      select 1
      from public.financial_transaction_clears existing
      where existing.transaction_id = ft.id
    )
  on conflict (transaction_id) do nothing;
  get diagnostics v_movements = row_count;

  return jsonb_build_object(
    'expenses', v_expenses,
    'receipts', v_receipts,
    'movements', v_movements
  );
end;
$$;

revoke all on function public.clear_store_expenses(uuid) from public, anon;
revoke all on function public.clear_store_receipts(uuid) from public, anon;
revoke all on function public.clear_store_financial_result(uuid) from public, anon;
revoke all on function public.clear_all_store_finances(uuid) from public, anon;
grant execute on function public.clear_store_expenses(uuid) to authenticated;
grant execute on function public.clear_store_receipts(uuid) to authenticated;
grant execute on function public.clear_store_financial_result(uuid) to authenticated;
grant execute on function public.clear_all_store_finances(uuid) to authenticated;
