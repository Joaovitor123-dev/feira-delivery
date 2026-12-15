import { supabase } from "./supabase";
import {
  isExpenseCategory,
  isOffer,
  isOrder,
  isProduct,
  isReceiptData,
  type Expense,
  type FinanceSettings,
  type FinancialTransaction,
  type Offer,
  type Order,
  type OrderStatus,
  type Product,
  type StoreSettings,
} from "./storeData";

export type AdminStoreData = {
  storeId: string;
  storeSlug: string;
  products: Product[];
  offers: Offer[];
  orders: Order[];
  invalidOrders: { displayId: string; reason: string }[];
  expenses: Expense[];
  transactions: FinancialTransaction[];
  clearedTransactionIds: string[];
  financeSettings: FinanceSettings;
  settings: StoreSettings;
  deliveryFee: number;
  freeDelivery: boolean;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function requireSupabase() {
  if (!supabase) throw new Error("A conexão com o Supabase não está configurada.");
  return supabase;
}

function throwQueryError(action: string, error: { message: string; code?: string }): never {
  throw new Error(`${action}: ${error.message}${error.code ? ` (${error.code})` : ""}`);
}

function parseProduct(value: unknown): Product {
  if (!isRecord(value)) throw new Error("O banco retornou um produto inválido.");
  const product = {
    id: Number(value.id),
    name: value.name,
    category: value.category,
    price: Number(value.price),
    unit: value.unit,
    stock: Number(value.stock),
    available: value.available,
    emoji: value.emoji,
    color: value.color,
    ...(typeof value.image === "string" ? { image: value.image } : {}),
    costPrice: value.cost_price === null || value.cost_price === undefined ? null : Number(value.cost_price),
  };
  if (!isProduct(product)) throw new Error("O banco retornou um produto inválido.");
  return product;
}

function parseOffer(value: unknown): Offer {
  if (!isRecord(value)) throw new Error("O banco retornou uma oferta inválida.");
  const offer = {
    id: value.id,
    productId: Number(value.product_id),
    discountPercent: Number(value.discount_percent),
    active: value.active,
  };
  if (!isOffer(offer)) throw new Error("O banco retornou uma oferta inválida.");
  return offer;
}

function parseOrder(value: unknown): Order {
  const displayId = isRecord(value) && typeof value.display_id === "string" ? value.display_id : "sem número";
  if (!isRecord(value) || !Array.isArray(value.order_items)) {
    throw new Error(`Pedido ${displayId}: os itens não foram retornados como uma lista.`);
  }
  const lines = value.order_items.map((line) => {
    if (!isRecord(line)) throw new Error(`Pedido ${displayId}: um item retornado pelo banco é inválido.`);
    return {
      name: line.name,
      quantity: Number(line.quantity),
      unit: line.unit,
      unitPrice: Number(line.unit_price),
      unitCost: line.unit_cost === null || line.unit_cost === undefined ? null : Number(line.unit_cost),
    };
  });
  const createdAt = typeof value.created_at === "string" ? value.created_at : "";
  const createdDate = new Date(createdAt);
  const order = {
    id: value.display_id,
    databaseId: value.id,
    customer: value.customer,
    phone: value.phone,
    time: Number.isNaN(createdDate.getTime())
      ? "Pedido recebido"
      : createdDate.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }),
    ...(createdAt ? { createdAt } : {}),
    ...(typeof value.paid_at === "string" ? { paidAt: value.paid_at } : {}),
    ...(typeof value.payment_due_date === "string" ? { paymentDueDate: value.payment_due_date } : {}),
    items: Number(value.items),
    subtotal: Number(value.subtotal),
    deliveryFee: Number(value.delivery_fee),
    total: Number(value.total),
    status: value.status,
    fulfillment: value.fulfillment,
    address: value.address,
    payment: value.payment,
    ...(typeof value.receipt_data === "string" ? { receiptData: value.receipt_data } : {}),
    ...(typeof value.receipt_name === "string" ? { receiptName: value.receipt_name } : {}),
    lines,
  };
  if (!isOrder(order)) {
    const invalidFields: string[] = [];
    if (typeof order.id !== "string") invalidFields.push("identificação");
    if (typeof order.customer !== "string") invalidFields.push("cliente");
    if (typeof order.phone !== "string") invalidFields.push("telefone");
    if (typeof order.time !== "string") invalidFields.push("horário");
    if (typeof order.createdAt === "string" && Number.isNaN(Date.parse(order.createdAt))) invalidFields.push("data");
    if (!Number.isFinite(order.items)) invalidFields.push("quantidade");
    if (!Number.isFinite(order.subtotal)) invalidFields.push("subtotal");
    if (!Number.isFinite(order.deliveryFee)) invalidFields.push("taxa de entrega");
    if (!Number.isFinite(order.total)) invalidFields.push("total");
    if (!["Recebido", "Em preparo", "Saiu para entrega", "Pronto para retirada", "Concluído", "Cancelado"].includes(String(order.status))) invalidFields.push("status");
    if (order.fulfillment !== "Entrega" && order.fulfillment !== "Retirada") invalidFields.push("tipo de entrega");
    if (typeof order.address !== "string") invalidFields.push("endereço");
    if (typeof order.payment !== "string") invalidFields.push("pagamento");
    if (order.receiptData !== undefined && !isReceiptData(order.receiptData)) invalidFields.push("comprovante");
    if ("receiptName" in order && typeof order.receiptName !== "string") invalidFields.push("nome do comprovante");
    if (!lines.every((line) =>
      typeof line.name === "string"
      && Number.isFinite(line.quantity)
      && line.quantity > 0
      && typeof line.unit === "string"
      && Number.isFinite(line.unitPrice)
      && line.unitPrice >= 0
      && (line.unitCost === null || (typeof line.unitCost === "number" && Number.isFinite(line.unitCost) && line.unitCost >= 0)),
    )) invalidFields.push("itens");
    if (invalidFields.length === 0) invalidFields.push("valores do pedido");
    throw new Error(`Pedido ${displayId}: campos incompatíveis (${invalidFields.join(", ")}).`);
  }
  return order;
}

function parseExpense(value: unknown): Expense {
  if (!isRecord(value)) throw new Error("O banco retornou uma despesa inválida.");
  const id = value.id;
  const description = value.description;
  const date = value.date;
  const dueDate = value.due_date;
  const category = value.category;
  const expense = {
    id,
    description,
    amount: Number(value.amount),
    date,
    dueDate,
    category,
    status: value.status,
  };
  if (typeof id !== "string"
    || typeof description !== "string"
    || !description.trim()
    || !Number.isFinite(expense.amount)
    || expense.amount <= 0
    || typeof date !== "string"
    || !/^\d{4}-\d{2}-\d{2}$/.test(date)
    || typeof dueDate !== "string"
    || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate)
    || !isExpenseCategory(category)
    || (value.status !== "paid" && value.status !== "pending")) {
    throw new Error("O banco retornou uma despesa inválida.");
  }
  return { id, description, amount: expense.amount, date, dueDate, category, status: value.status };
}

function parseTransaction(value: unknown): FinancialTransaction {
  if (!isRecord(value)
    || typeof value.id !== "string"
    || !["income", "expense", "adjustment"].includes(String(value.kind))
    || !["order", "expense", "manual"].includes(String(value.source))
    || typeof value.description !== "string"
    || typeof value.occurred_on !== "string"
    || (value.payment_method !== null && typeof value.payment_method !== "string")
    || (value.reverses_id !== null && typeof value.reverses_id !== "string")) {
    throw new Error("O banco retornou uma movimentação financeira inválida.");
  }
  const amount = Number(value.amount);
  if (!Number.isFinite(amount) || amount === 0) throw new Error("O banco retornou uma movimentação financeira inválida.");
  return {
    id: value.id,
    kind: value.kind as FinancialTransaction["kind"],
    source: value.source as FinancialTransaction["source"],
    description: value.description,
    amount,
    occurredOn: value.occurred_on,
    paymentMethod: value.payment_method,
    reversesId: value.reverses_id,
  };
}

function parseStore(value: unknown): { id: string; slug: string; settings: StoreSettings; deliveryFee: number; freeDelivery: boolean; financeSettings: FinanceSettings } {
  if (!isRecord(value)
    || typeof value.id !== "string"
    || typeof value.slug !== "string"
    || typeof value.name !== "string"
    || typeof value.description !== "string"
    || typeof value.whatsapp !== "string"
    || typeof value.pix_key !== "string"
    || typeof value.opening_hours !== "string"
    || typeof value.free_delivery !== "boolean") {
    throw new Error("A loja vinculada à conta contém dados inválidos.");
  }
  const deliveryFee = Number(value.delivery_fee);
  const financeSettings = {
    pixFeePercent: Number(value.pix_fee_percent),
    cashFeePercent: Number(value.cash_fee_percent),
    cardFeePercent: Number(value.card_fee_percent),
    deliveryCost: Number(value.delivery_cost),
  };
  if (!Number.isFinite(deliveryFee) || deliveryFee < 0) {
    throw new Error("A taxa de entrega da loja é inválida.");
  }
  if (Object.values(financeSettings).some((amount) => !Number.isFinite(amount) || amount < 0)) {
    throw new Error("As configurações financeiras da loja são inválidas.");
  }
  return {
    id: value.id,
    slug: value.slug,
    settings: {
      name: value.name,
      description: value.description,
      whatsapp: value.whatsapp,
      pixKey: value.pix_key,
      openingHours: value.opening_hours,
    },
    deliveryFee,
    freeDelivery: value.free_delivery,
    financeSettings,
  };
}

export async function fetchAdminStoreData(): Promise<AdminStoreData | null> {
  const client = requireSupabase();
  const { data: storeData, error: storeError } = await client
    .from("stores")
    .select("id, slug, name, description, whatsapp, pix_key, opening_hours, delivery_fee, free_delivery, pix_fee_percent, cash_fee_percent, card_fee_percent, delivery_cost")
    .maybeSingle();
  if (storeError) throwQueryError("Não foi possível carregar a loja vinculada à conta", storeError);
  if (!storeData) return null;
  const store = parseStore(storeData);

  const [productsResult, offersResult, ordersResult, expensesResult, transactionsResult, clearedTransactionsResult] = await Promise.all([
    client.from("products").select("*").eq("store_id", store.id).order("name"),
    client.from("offers").select("*").eq("store_id", store.id).order("created_at", { ascending: false }),
    client.from("orders")
      .select("id, display_id, customer, phone, created_at, paid_at, payment_due_date, items, subtotal, delivery_fee, total, status, fulfillment, address, payment, receipt_data, receipt_name, order_items(name, quantity, unit, unit_price, unit_cost)")
      .eq("store_id", store.id)
      .order("created_at", { ascending: false }),
    client.from("expenses").select("*").eq("store_id", store.id).is("archived_at", null).order("date", { ascending: false }),
    client.from("financial_transactions").select("id, kind, source, description, amount, occurred_on, payment_method, reverses_id").eq("store_id", store.id).order("occurred_on", { ascending: false }).order("created_at", { ascending: false }),
    client.from("financial_transaction_clears").select("transaction_id").eq("store_id", store.id),
  ]);
  if (productsResult.error) throwQueryError("Não foi possível carregar os produtos", productsResult.error);
  if (offersResult.error) throwQueryError("Não foi possível carregar as ofertas", offersResult.error);
  if (ordersResult.error) throwQueryError("Não foi possível carregar os pedidos", ordersResult.error);
  if (expensesResult.error) throwQueryError("Não foi possível carregar as despesas", expensesResult.error);
  if (transactionsResult.error) throwQueryError("Não foi possível carregar o fluxo de caixa", transactionsResult.error);
  if (clearedTransactionsResult.error) throwQueryError("Não foi possível carregar o histórico arquivado do fluxo de caixa", clearedTransactionsResult.error);

  const orders: Order[] = [];
  const invalidOrders: AdminStoreData["invalidOrders"] = [];
  for (const value of ordersResult.data) {
    try {
      orders.push(parseOrder(value));
    } catch (error) {
      const displayId = isRecord(value) && typeof value.display_id === "string" ? value.display_id : "sem número";
      const reason = error instanceof Error ? error.message : `Pedido ${displayId}: não foi possível validar os dados.`;
      console.error("Um pedido inválido foi omitido do painel.", { displayId, reason });
      invalidOrders.push({ displayId, reason });
    }
  }

  const clearedTransactionIds = new Set(clearedTransactionsResult.data.map((item) => item.transaction_id));

  return {
    storeId: store.id,
    storeSlug: store.slug,
    products: productsResult.data.map(parseProduct),
    offers: offersResult.data.map(parseOffer),
    orders,
    invalidOrders,
    expenses: expensesResult.data.map(parseExpense),
    transactions: transactionsResult.data.map(parseTransaction),
    clearedTransactionIds: [...clearedTransactionIds],
    financeSettings: store.financeSettings,
    settings: store.settings,
    deliveryFee: store.deliveryFee,
    freeDelivery: store.freeDelivery,
  };
}

export async function createAdminStore(ownerId: string, name: string, slug: string): Promise<void> {
  const { error } = await requireSupabase()
    .from("stores")
    .insert({
      owner_id: ownerId,
      slug,
      name: name.trim(),
    });
  if (!error) return;
  if (error.code === "23505" && error.message.includes("stores_slug_key")) {
    throw new Error("Esse endereço de loja já está em uso. Escolha outro.");
  }
  if (error.code === "23505" && error.message.includes("stores_owner_id_key")) {
    throw new Error("Esta conta já possui uma loja.");
  }
  if (error.code === "42501") {
    throw new Error("O Supabase ainda não liberou a criação de lojas. Execute a migration 20261205230000_multi_tenant_accounts.sql no SQL Editor e tente novamente.");
  }
  throwQueryError("Não foi possível criar a loja", error);
}

export async function saveStoreSettings(
  storeId: string,
  settings: StoreSettings,
): Promise<void> {
  const { error } = await requireSupabase()
    .from("stores")
    .update({
      name: settings.name.trim(),
      description: settings.description.trim(),
      whatsapp: settings.whatsapp.trim(),
      pix_key: settings.pixKey.trim(),
      opening_hours: settings.openingHours.trim(),
    })
    .eq("id", storeId);
  if (error) throwQueryError("Não foi possível salvar as configurações da loja", error);
}

export async function saveDeliverySettings(
  storeId: string,
  changes: { deliveryFee?: number; freeDelivery?: boolean },
): Promise<void> {
  const update: Record<string, number | boolean> = {};
  if (changes.deliveryFee !== undefined) update.delivery_fee = changes.deliveryFee;
  if (changes.freeDelivery !== undefined) update.free_delivery = changes.freeDelivery;
  const { error } = await requireSupabase().from("stores").update(update).eq("id", storeId);
  if (error) throwQueryError("Não foi possível salvar a forma de entrega", error);
}

export async function saveProduct(
  storeId: string,
  product: Omit<Product, "id">,
  productId?: number,
): Promise<Product> {
  const client = requireSupabase();
  const values = {
    name: product.name,
    category: product.category,
    price: product.price,
    unit: product.unit,
    stock: product.stock,
    available: product.available,
    emoji: product.emoji,
    color: product.color,
    image: product.image ?? null,
    cost_price: product.costPrice ?? null,
  };
  const query = productId === undefined
    ? client.from("products").insert({ ...values, store_id: storeId })
    : client.from("products").update(values).eq("id", productId).eq("store_id", storeId);
  const { data, error } = await query.select("*").single();
  if (error) throwQueryError("Não foi possível salvar o produto", error);
  return parseProduct(data);
}

export async function deleteProduct(storeId: string, productId: number): Promise<void> {
  const { error } = await requireSupabase()
    .from("products")
    .delete()
    .eq("id", productId)
    .eq("store_id", storeId);
  if (error) throwQueryError("Não foi possível excluir o produto", error);
}

export async function saveOffer(storeId: string, offer: Offer): Promise<Offer> {
  const { data, error } = await requireSupabase()
    .from("offers")
    .upsert({
      store_id: storeId,
      product_id: offer.productId,
      discount_percent: offer.discountPercent,
      active: offer.active,
    }, { onConflict: "store_id,product_id" })
    .select("*")
    .single();
  if (error) throwQueryError("Não foi possível salvar a oferta", error);
  return parseOffer(data);
}

export async function deleteOffer(storeId: string, offerId: string): Promise<void> {
  const { error } = await requireSupabase()
    .from("offers")
    .delete()
    .eq("store_id", storeId)
    .eq("id", offerId);
  if (error) throwQueryError("Não foi possível excluir a oferta", error);
}

export async function updateOrderStatus(
  storeId: string,
  displayId: string,
  status: OrderStatus,
): Promise<void> {
  const { data, error } = await requireSupabase()
    .from("orders")
    .update({ status })
    .eq("store_id", storeId)
    .eq("display_id", displayId)
    .neq("status", "Cancelado")
    .select("id")
    .maybeSingle();
  if (error) throwQueryError("Não foi possível atualizar o pedido", error);
  if (!data) throw new Error("Este pedido não pode mais ser atualizado.");
}

export async function deleteOrdersByStatus(storeId: string, status: "Concluído" | "Cancelado"): Promise<number> {
  const { count, error } = await requireSupabase()
    .from("orders")
    .delete({ count: "exact" })
    .eq("store_id", storeId)
    .eq("status", status);
  if (error) throwQueryError(`Não foi possível excluir os pedidos ${status === "Concluído" ? "finalizados" : "cancelados"}`, error);
  return count ?? 0;
}

export async function createExpense(
  storeId: string,
  expense: Omit<Expense, "id">,
): Promise<Expense> {
  const { data, error } = await requireSupabase().rpc("save_store_expense", {
    p_store_id: storeId,
    p_expense_id: null,
    p_description: expense.description,
    p_amount: expense.amount,
    p_date: expense.date,
    p_due_date: expense.dueDate,
    p_category: expense.category,
    p_status: expense.status,
  });
  if (error) throwQueryError("Não foi possível registrar a despesa", error);
  return parseExpense(data);
}

export async function updateExpense(storeId: string, expense: Expense): Promise<Expense> {
  const { data, error } = await requireSupabase().rpc("save_store_expense", {
    p_store_id: storeId,
    p_expense_id: expense.id,
    p_description: expense.description,
    p_amount: expense.amount,
    p_date: expense.date,
    p_due_date: expense.dueDate,
    p_category: expense.category,
    p_status: expense.status,
  });
  if (error) throwQueryError("Não foi possível atualizar a despesa", error);
  return parseExpense(data);
}

export async function removeExpense(storeId: string, expenseId: string): Promise<void> {
  const { error } = await requireSupabase().rpc("archive_store_expense", {
    p_store_id: storeId,
    p_expense_id: expenseId,
  });
  if (error) throwQueryError("Não foi possível excluir a despesa", error);
}

export async function saveFinanceSettings(storeId: string, settings: FinanceSettings): Promise<void> {
  const { error } = await requireSupabase().rpc("save_finance_settings", {
    p_store_id: storeId,
    p_pix_fee_percent: settings.pixFeePercent,
    p_cash_fee_percent: settings.cashFeePercent,
    p_card_fee_percent: settings.cardFeePercent,
    p_delivery_cost: settings.deliveryCost,
  });
  if (error) throwQueryError("Não foi possível salvar as configurações financeiras", error);
}

export async function confirmOrderPayment(storeId: string, orderId: string): Promise<boolean> {
  const { data, error } = await requireSupabase().rpc("confirm_order_payment", {
    p_store_id: storeId,
    p_order_id: orderId,
  });
  if (error) throwQueryError("Não foi possível confirmar o pagamento", error);
  return data === true;
}

export async function createFinancialMovement(
  storeId: string,
  movement: { kind: "income" | "expense"; description: string; amount: number; occurredOn: string; paymentMethod: string },
): Promise<FinancialTransaction> {
  const { data, error } = await requireSupabase().rpc("add_manual_financial_movement", {
    p_store_id: storeId,
    p_kind: movement.kind,
    p_description: movement.description,
    p_amount: movement.amount,
    p_occurred_on: movement.occurredOn,
    p_payment_method: movement.paymentMethod,
  });
  if (error) throwQueryError("Não foi possível registrar a movimentação", error);
  return parseTransaction(data);
}

export async function clearFinancialTransactions(storeId: string): Promise<number> {
  const { data, error } = await requireSupabase().rpc("clear_manual_financial_transactions", {
    p_store_id: storeId,
  });
  if (error?.code === "PGRST202" || error?.code === "42883") {
    throw new Error("A limpeza do fluxo de caixa ainda não foi atualizada no Supabase. Execute a migration 20261209110000_clear_all_cashflow_and_pdf_receipts.sql.");
  }
  if (error) throwQueryError("Não foi possível limpar o fluxo de caixa", error);
  if (typeof data !== "number" || !Number.isInteger(data) || data < 0) {
    throw new Error("O servidor retornou uma contagem inválida de movimentações limpas.");
  }
  return data;
}

export async function clearStoreExpenses(storeId: string): Promise<number> {
  const { data, error } = await requireSupabase().rpc("clear_store_expenses", {
    p_store_id: storeId,
  });
  if (error) throwQueryError("Não foi possível apagar as despesas", error);
  if (typeof data !== "number" || !Number.isInteger(data) || data < 0) {
    throw new Error("O servidor retornou uma contagem inválida de despesas apagadas.");
  }
  return data;
}

export async function clearStoreReceipts(storeId: string): Promise<number> {
  const { data, error } = await requireSupabase().rpc("clear_store_receipts", {
    p_store_id: storeId,
  });
  if (error) throwQueryError("Não foi possível apagar os recebimentos", error);
  if (typeof data !== "number" || !Number.isInteger(data) || data < 0) {
    throw new Error("O servidor retornou uma contagem inválida de recebimentos apagados.");
  }
  return data;
}

export async function clearStoreFinancialResult(storeId: string): Promise<{ expenses: number; receipts: number }> {
  const { data, error } = await requireSupabase().rpc("clear_store_financial_result", {
    p_store_id: storeId,
  });
  if (error) throwQueryError("Não foi possível apagar o resultado", error);
  if (!data || typeof data !== "object"
    || typeof data.expenses !== "number"
    || typeof data.receipts !== "number") {
    throw new Error("O servidor retornou uma resposta inválida ao apagar o resultado.");
  }
  return { expenses: data.expenses, receipts: data.receipts };
}

export async function clearAllStoreFinances(storeId: string): Promise<{ expenses: number; receipts: number; movements: number }> {
  const { data, error } = await requireSupabase().rpc("clear_all_store_finances", {
    p_store_id: storeId,
  });
  if (error) throwQueryError("Não foi possível apagar todos os dados financeiros", error);
  if (!data || typeof data !== "object"
    || typeof data.expenses !== "number"
    || typeof data.receipts !== "number"
    || typeof data.movements !== "number") {
    throw new Error("O servidor retornou uma resposta inválida ao apagar todos os dados financeiros.");
  }
  return { expenses: data.expenses, receipts: data.receipts, movements: data.movements };
}
