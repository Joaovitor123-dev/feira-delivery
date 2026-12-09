create table if not exists public.financial_transaction_clears (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  transaction_id uuid not null unique references public.financial_transactions(id) on delete cascade,
  cleared_at timestamptz not null default now(),
  cleared_by uuid not null references auth.users(id)
);

create index if not exists financial_transaction_clears_store_idx
  on public.financial_transaction_clears (store_id, cleared_at desc);

alter table public.financial_transaction_clears enable row level security;
revoke all on public.financial_transaction_clears from anon, authenticated;
grant select on public.financial_transaction_clears to authenticated;

create policy "Store owners can read their cleared financial movements"
  on public.financial_transaction_clears for select to authenticated
  using (exists (
    select 1 from public.stores s
    where s.id = financial_transaction_clears.store_id
      and s.owner_id = (select auth.uid())
  ));

create or replace function public.clear_manual_financial_transactions(p_store_id uuid)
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

revoke all on function public.clear_manual_financial_transactions(uuid) from public, anon;
grant execute on function public.clear_manual_financial_transactions(uuid) to authenticated;
