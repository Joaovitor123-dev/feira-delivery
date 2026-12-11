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
  if row(new.amount, new.date, new.category, new.description, new.status, new.archived_at)
    is distinct from row(old.amount, old.date, old.category, old.description, old.status, old.archived_at) then
    new.finance_revision := old.finance_revision + 1;
  end if;
  return new;
end;
$$;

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
    if row(new.amount, new.date, new.category, new.description, new.status, new.archived_at)
      is distinct from row(old.amount, old.date, old.category, old.description, old.status, old.archived_at) then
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
        or row(new.amount, new.date, new.category, new.description)
          is distinct from row(old.amount, old.date, old.category, old.description));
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
