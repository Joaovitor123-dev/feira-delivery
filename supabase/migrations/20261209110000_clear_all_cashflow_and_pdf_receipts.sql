alter table public.orders
  drop constraint if exists orders_receipt_data_check,
  add constraint orders_receipt_data_check check (
    receipt_data is null
    or (
      length(receipt_data) <= 1000000
      and (
        receipt_data like 'data:image/jpeg;base64,%'
        or receipt_data like 'data:application/pdf;base64,JVBERi0%'
      )
    )
  );

create or replace function public.create_public_order(
  p_store_slug text,
  p_customer text,
  p_phone text,
  p_fulfillment text,
  p_address text,
  p_payment text,
  p_receipt_data text,
  p_receipt_name text,
  p_lines jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_store public.stores%rowtype;
  v_line record;
  v_product public.products%rowtype;
  v_discount integer;
  v_unit_price numeric(10, 2);
  v_subtotal numeric(12, 2) := 0;
  v_delivery_fee numeric(10, 2) := 0;
  v_total numeric(12, 2);
  v_order_id uuid := gen_random_uuid();
  v_display_id text := '#' || upper(left(replace(gen_random_uuid()::text, '-', ''), 8));
  v_line_count integer;
  v_unique_count integer;
  v_order_lines jsonb := '[]'::jsonb;
  v_created_at timestamptz := now();
  v_receipt_data text := nullif(p_receipt_data, '');
begin
  if p_customer is null or length(btrim(p_customer)) not between 1 and 120 then
    raise exception 'INVALID_CUSTOMER' using errcode = '22023';
  end if;
  if p_phone is null
    or length(btrim(p_phone)) not between 8 and 32
    or length(regexp_replace(p_phone, '\D', '', 'g')) not between 8 and 15 then
    raise exception 'INVALID_PHONE' using errcode = '22023';
  end if;
  if p_fulfillment is null or p_fulfillment not in ('Entrega', 'Retirada') then
    raise exception 'INVALID_FULFILLMENT' using errcode = '22023';
  end if;
  if p_payment is null or p_payment not in ('Pix', 'Dinheiro na entrega/retirada', 'Cartão na entrega/retirada') then
    raise exception 'INVALID_PAYMENT' using errcode = '22023';
  end if;
  if p_fulfillment = 'Entrega' and length(btrim(coalesce(p_address, ''))) not between 5 and 300 then
    raise exception 'INVALID_ADDRESS' using errcode = '22023';
  end if;
  if p_lines is null or jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) not between 1 and 50 then
    raise exception 'INVALID_ORDER_LINES' using errcode = '22023';
  end if;
  if p_receipt_name is not null and length(p_receipt_name) > 255 then
    raise exception 'INVALID_RECEIPT_NAME' using errcode = '22023';
  end if;
  if v_receipt_data is not null
    and (
      length(v_receipt_data) > 1000000
      or (
        v_receipt_data not like 'data:image/jpeg;base64,%'
        and v_receipt_data not like 'data:application/pdf;base64,JVBERi0%'
      )
    ) then
    raise exception 'INVALID_RECEIPT' using errcode = '22023';
  end if;

  select count(*), count(distinct line.product_id)
    into v_line_count, v_unique_count
  from jsonb_to_recordset(p_lines) as line(product_id bigint, quantity numeric);
  if v_line_count not between 1 and 50 or v_line_count <> v_unique_count then
    raise exception 'INVALID_ORDER_LINES' using errcode = '22023';
  end if;

  select * into v_store
  from public.stores
  where slug = p_store_slug and active
  for share;
  if not found then
    raise exception 'STORE_UNAVAILABLE' using errcode = 'P0001';
  end if;

  if p_payment = 'Pix' and (length(btrim(v_store.pix_key)) = 0 or v_receipt_data is null) then
    raise exception 'PIX_NOT_CONFIGURED_OR_RECEIPT_MISSING' using errcode = '22023';
  end if;
  if p_fulfillment = 'Entrega' and not v_store.free_delivery then
    v_delivery_fee := v_store.delivery_fee;
  end if;

  for v_line in
    select line.product_id, line.quantity
    from jsonb_to_recordset(p_lines) as line(product_id bigint, quantity numeric)
    order by line.product_id
  loop
    if v_line.product_id is null or v_line.quantity is null or v_line.quantity <= 0 or v_line.quantity > 1000 then
      raise exception 'INVALID_ORDER_LINE' using errcode = '22023';
    end if;

    select * into v_product
    from public.products
    where id = v_line.product_id
      and store_id = v_store.id
      and available
      and stock >= v_line.quantity
    for update;
    if not found then
      raise exception 'PRODUCT_UNAVAILABLE' using errcode = 'P0001';
    end if;
    if (v_product.unit = 'kg' and mod(v_line.quantity, 0.5) <> 0)
      or (v_product.unit <> 'kg' and trunc(v_line.quantity) <> v_line.quantity) then
      raise exception 'INVALID_ORDER_QUANTITY' using errcode = '22023';
    end if;

    select o.discount_percent into v_discount
    from public.offers o
    where o.store_id = v_store.id and o.product_id = v_product.id and o.active
    limit 1;
    v_unit_price := round(v_product.price * (100 - coalesce(v_discount, 0)) / 100, 2);
    v_subtotal := v_subtotal + round(v_unit_price * v_line.quantity, 2);
    v_order_lines := v_order_lines || jsonb_build_array(jsonb_build_object(
      'product_id', v_product.id,
      'name', v_product.name,
      'quantity', v_line.quantity,
      'unit', v_product.unit,
      'unit_price', v_unit_price
    ));

    update public.products
    set stock = stock - v_line.quantity,
        available = stock - v_line.quantity > 0
    where id = v_product.id;
  end loop;

  v_total := v_subtotal + v_delivery_fee;
  insert into public.orders (
    id, display_id, store_id, customer, phone, created_at, items, subtotal,
    delivery_fee, total, status, fulfillment, address, payment, receipt_data, receipt_name
  ) values (
    v_order_id, v_display_id, v_store.id, btrim(p_customer), btrim(p_phone), v_created_at,
    v_line_count, v_subtotal, v_delivery_fee, v_total, 'Recebido', p_fulfillment,
    case when p_fulfillment = 'Entrega' then btrim(p_address) else '' end,
    p_payment, v_receipt_data, nullif(p_receipt_name, '')
  );

  insert into public.order_items (order_id, product_id, name, quantity, unit, unit_price)
  select
    v_order_id,
    (line.value ->> 'product_id')::bigint,
    line.value ->> 'name',
    (line.value ->> 'quantity')::numeric,
    line.value ->> 'unit',
    (line.value ->> 'unit_price')::numeric
  from jsonb_array_elements(v_order_lines) as line(value);

  return jsonb_build_object(
    'id', v_display_id,
    'customer', btrim(p_customer),
    'phone', btrim(p_phone),
    'time', 'Pedido recebido',
    'createdAt', v_created_at,
    'items', v_line_count,
    'subtotal', v_subtotal,
    'deliveryFee', v_delivery_fee,
    'total', v_total,
    'status', 'Recebido',
    'fulfillment', p_fulfillment,
    'address', case when p_fulfillment = 'Entrega' then btrim(p_address) else '' end,
    'payment', p_payment,
    'receiptData', v_receipt_data,
    'receiptName', nullif(p_receipt_name, ''),
    'lines', (
      select jsonb_agg(jsonb_build_object(
        'name', line.value ->> 'name',
        'quantity', (line.value ->> 'quantity')::numeric,
        'unit', line.value ->> 'unit',
        'unitPrice', (line.value ->> 'unit_price')::numeric
      ))
      from jsonb_array_elements(v_order_lines) as line(value)
    )
  );
end;
$$;

revoke all on function public.create_public_order(text, text, text, text, text, text, text, text, jsonb) from public;
grant execute on function public.create_public_order(text, text, text, text, text, text, text, text, jsonb) to anon, authenticated;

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
