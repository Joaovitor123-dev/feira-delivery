do $$
begin
  if exists (
    select 1
    from public.stores
    where owner_id is not null
    group by owner_id
    having count(*) > 1
  ) then
    raise exception 'Each account must own at most one store before applying this migration.';
  end if;
end;
$$;

create unique index if not exists stores_owner_id_key
  on public.stores(owner_id)
  where owner_id is not null;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'stores_slug_not_reserved'
      and conrelid = 'public.stores'::regclass
  ) then
    alter table public.stores
      add constraint stores_slug_not_reserved
      check (slug not in ('painel', 'loja', 'feira-delivery'));
  end if;
end;
$$;

grant insert on public.stores to authenticated;

drop policy if exists "Store owners can create their store" on public.stores;
create policy "Store owners can create their store"
  on public.stores for insert to authenticated
  with check (owner_id = (select auth.uid()));
