create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  description text not null check (length(btrim(description)) between 1 and 200),
  amount numeric(10, 2) not null check (amount > 0),
  date date not null,
  category text not null check (category in ('Mercadorias', 'Embalagens', 'Transporte', 'Contas', 'Outros')),
  created_at timestamptz not null default now()
);

alter table public.expenses enable row level security;

revoke all on public.expenses from anon, authenticated;
grant select, insert, delete on public.expenses to authenticated;

create policy "Store owners can manage expenses"
  on public.expenses for all to authenticated
  using (exists (
    select 1 from public.stores s
    where s.id = expenses.store_id and s.owner_id = (select auth.uid())
  ))
  with check (exists (
    select 1 from public.stores s
    where s.id = expenses.store_id and s.owner_id = (select auth.uid())
  ));
