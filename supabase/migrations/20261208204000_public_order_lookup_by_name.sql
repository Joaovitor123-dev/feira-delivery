create or replace function public.get_public_orders_by_customer(
  p_store_slug text,
  p_customer_name text,
  p_phone text
)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_orders jsonb;
  v_customer_name text := regexp_replace(lower(btrim(coalesce(p_customer_name, ''))), '[[:space:]]+', ' ', 'g');
  v_phone_digits text := regexp_replace(coalesce(p_phone, ''), '\D', '', 'g');
begin
  if p_store_slug is null
    or length(v_customer_name) not between 1 and 120
    or length(v_phone_digits) not between 8 and 15 then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(
    jsonb_build_object(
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
    ) order by o.created_at desc
  ), '[]'::jsonb)
  into v_orders
  from public.orders o
  join public.stores s on s.id = o.store_id
  where s.slug = p_store_slug
    and regexp_replace(lower(btrim(o.customer)), '[[:space:]]+', ' ', 'g') = v_customer_name
    and regexp_replace(o.phone, '\D', '', 'g') = v_phone_digits;

  return v_orders;
end;
$$;

revoke all on function public.get_public_orders_by_customer(text, text, text) from public;
grant execute on function public.get_public_orders_by_customer(text, text, text) to anon, authenticated;
