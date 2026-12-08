alter table public.orders
  drop constraint if exists orders_status_check;

alter table public.orders
  add constraint orders_status_check
  check (status in (
    'Recebido',
    'Em preparo',
    'Saiu para entrega',
    'Pronto para retirada',
    'Concluído',
    'Cancelado'
  ));

create or replace function public.get_public_order(
  p_store_slug text,
  p_display_id text,
  p_phone text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order jsonb;
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if p_display_id is null
    or upper(btrim(p_display_id)) !~ '^#[A-F0-9]{8}$'
    or length(v_phone_digits) not between 8 and 15 then
    return null;
  end if;

  select jsonb_build_object(
    'id', o.display_id,
    'time', 'Pedido recebido',
    'createdAt', o.created_at,
    'items', o.items,
    'subtotal', o.subtotal,
    'deliveryFee', o.delivery_fee,
    'total', o.total,
    'status', o.status,
    'fulfillment', o.fulfillment,
    'payment', o.payment,
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'name', oi.name,
        'quantity', oi.quantity,
        'unit', oi.unit,
        'unitPrice', oi.unit_price
      ) order by oi.id)
      from public.order_items oi
      where oi.order_id = o.id
    ), '[]'::jsonb)
  )
  into v_order
  from public.orders o
  join public.stores s on s.id = o.store_id
  where s.slug = p_store_slug
    and upper(o.display_id) = upper(btrim(p_display_id))
    and regexp_replace(o.phone, '\D', '', 'g') = v_phone_digits;

  return v_order;
end;
$$;

create or replace function public.cancel_public_order(
  p_store_slug text,
  p_display_id text,
  p_phone text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_order public.orders%rowtype;
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if p_display_id is null
    or upper(btrim(p_display_id)) !~ '^#[A-F0-9]{8}$'
    or length(v_phone_digits) not between 8 and 15 then
    return false;
  end if;

  select o.* into v_order
  from public.orders o
  join public.stores s on s.id = o.store_id
  where s.slug = p_store_slug
    and upper(o.display_id) = upper(btrim(p_display_id))
    and regexp_replace(o.phone, '\D', '', 'g') = v_phone_digits
  for update of o;

  if not found or v_order.status <> 'Recebido' then
    return false;
  end if;

  update public.orders
  set status = 'Cancelado'
  where id = v_order.id;

  update public.products p
  set stock = p.stock + items.quantity,
      available = p.available or p.stock = 0
  from (
    select oi.product_id, sum(oi.quantity) as quantity
    from public.order_items oi
    where oi.order_id = v_order.id
      and oi.product_id is not null
    group by oi.product_id
  ) items
  where p.id = items.product_id
    and p.store_id = v_order.store_id;

  return true;
end;
$$;

revoke all on function public.get_public_order(text, text, text) from public;
revoke all on function public.cancel_public_order(text, text, text) from public;
grant execute on function public.get_public_order(text, text, text) to anon, authenticated;
grant execute on function public.cancel_public_order(text, text, text) to anon, authenticated;
