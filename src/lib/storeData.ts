export type Product = {
  id: number;
  name: string;
  category: string;
  price: number;
  unit: string;
  stock: number;
  available: boolean;
  emoji: string;
  color: string;
  image?: string;
  costPrice?: number | null;
};

export type OrderStatus = "Recebido" | "Em preparo" | "Saiu para entrega" | "Pronto para retirada" | "Concluído" | "Cancelado";
export type Fulfillment = "Entrega" | "Retirada";

export type Order = {
  id: string;
  databaseId?: string;
  customer: string;
  phone: string;
  time: string;
  createdAt?: string;
  paidAt?: string;
  paymentDueDate?: string;
  items: number;
  subtotal: number;
  deliveryFee: number;
  total: number;
  status: OrderStatus;
  fulfillment: Fulfillment;
  address: string;
  payment: string;
  receiptData?: string;
  receiptName?: string;
  lines: { name: string; quantity: number; unit: string; unitPrice: number; unitCost?: number | null }[];
};

export type StoreSettings = {
  name: string;
  description: string;
  whatsapp: string;
  pixKey: string;
  openingHours: string;
};

export type Offer = {
  id: string;
  productId: number;
  discountPercent: number;
  active: boolean;
};

export type ExpenseCategory = string;
export type Expense = {
  id: string;
  description: string;
  amount: number;
  date: string;
  dueDate: string;
  category: ExpenseCategory;
  status: "paid" | "pending";
};

export type FinanceSettings = {
  pixFeePercent: number;
  cashFeePercent: number;
  cardFeePercent: number;
  deliveryCost: number;
};

export type FinancialTransaction = {
  id: string;
  kind: "income" | "expense" | "adjustment";
  source: "order" | "expense" | "manual";
  description: string;
  amount: number;
  occurredOn: string;
  paymentMethod: string | null;
  reversesId?: string | null;
};

export function isReceiptData(value: unknown): value is string {
  return typeof value === "string"
    && (value.startsWith("data:image/jpeg;base64,") || value.startsWith("data:application/pdf;base64,"));
}

export type SoldProduct = {
  name: string;
  unit: string;
  quantity: number;
  revenue: number;
};

export const PRODUCTS_STORAGE_KEY = "feira-products-v2";
export const ORDERS_STORAGE_KEY = "feira-orders-v1";
export const EXPENSES_STORAGE_KEY = "feira-expenses-v1";
export const FINANCIAL_TRANSACTIONS_STORAGE_KEY = "feira-financial-transactions-v1";
export const FINANCIAL_TRANSACTION_CLEARS_STORAGE_KEY = "feira-financial-transaction-clears-v1";
export const DELIVERY_FEE_STORAGE_KEY = "feira-delivery-fee-v1";
export const FREE_DELIVERY_STORAGE_KEY = "feira-free-delivery-v1";
export const STORE_SETTINGS_STORAGE_KEY = "feira-store-settings-v1";
export const OFFERS_STORAGE_KEY = "feira-offers-v1";
export const DEFAULT_TENANT_SLUG = "feira-da-familia";

export const DEFAULT_STORE_SETTINGS: StoreSettings = {
  name: "feirafamilia",
  description: "Frutas, verduras e carinho todos os dias.",
  whatsapp: "",
  pixKey: "",
  openingHours: "Todos os dias, das 8h às 18h",
};

export const money = (value: number) =>
  value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });

export function tenantStorageKey(key: string, tenantSlug: string): string {
  return `${key}:${tenantSlug}`;
}

export function createId(): string {
  const cryptoApi = typeof crypto === "undefined" ? undefined : crypto;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();

  if (cryptoApi && typeof cryptoApi.getRandomValues === "function") {
    const bytes = cryptoApi.getRandomValues(new Uint8Array(16));
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
    return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex.slice(6, 8).join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10).join("")}`;
  }

  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function readTenantStorage(key: string, tenantSlug: string): string | null {
  const scopedKey = tenantStorageKey(key, tenantSlug);
  const scopedValue = localStorage.getItem(scopedKey);
  if (scopedValue !== null) return scopedValue;
  if (tenantSlug !== DEFAULT_TENANT_SLUG) return null;

  const legacyValue = localStorage.getItem(key);
  if (legacyValue !== null) localStorage.setItem(scopedKey, legacyValue);
  return legacyValue;
}

function normalizeTenantSlug(value: string | undefined): string {
  const slug = value?.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return slug && slug !== "painel" && slug !== "loja" ? slug : DEFAULT_TENANT_SLUG;
}

export function readAppRoute(pathname = window.location.pathname): { tenantSlug: string; isCustomerStore: boolean } {
  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) return { tenantSlug: DEFAULT_TENANT_SLUG, isCustomerStore: false };
  if (segments[0] === "painel") {
    return { tenantSlug: normalizeTenantSlug(segments[1]), isCustomerStore: false };
  }
  if (segments[0] === "loja") {
    return { tenantSlug: normalizeTenantSlug(segments[1]), isCustomerStore: true };
  }
  if (segments.length === 1) {
    return { tenantSlug: normalizeTenantSlug(segments[0]), isCustomerStore: true };
  }
  return { tenantSlug: DEFAULT_TENANT_SLUG, isCustomerStore: false };
}

export function storefrontPath(tenantSlug: string): string {
  return `/${tenantSlug}`;
}

function storeNameFromSlug(tenantSlug: string): string {
  if (tenantSlug === DEFAULT_TENANT_SLUG) return DEFAULT_STORE_SETTINGS.name;
  return tenantSlug.split("-").map((part) => part.charAt(0).toLocaleUpperCase("pt-BR") + part.slice(1)).join(" ");
}

export function isProduct(value: unknown): value is Product {
  return typeof value === "object"
    && value !== null
    && "id" in value
    && typeof value.id === "number"
    && Number.isFinite(value.id)
    && "name" in value
    && typeof value.name === "string"
    && "category" in value
    && typeof value.category === "string"
    && "price" in value
    && typeof value.price === "number"
    && Number.isFinite(value.price)
    && value.price > 0
    && "unit" in value
    && typeof value.unit === "string"
    && "stock" in value
    && typeof value.stock === "number"
    && Number.isFinite(value.stock)
    && value.stock >= 0
    && "available" in value
    && typeof value.available === "boolean"
    && "emoji" in value
    && typeof value.emoji === "string"
    && "color" in value
    && typeof value.color === "string"
    && (!("image" in value) || typeof value.image === "string")
    && (!("costPrice" in value) || value.costPrice === null || (typeof value.costPrice === "number" && Number.isFinite(value.costPrice) && value.costPrice >= 0));
}

function isOrderLine(value: unknown): value is Order["lines"][number] {
  return typeof value === "object"
    && value !== null
    && "name" in value
    && typeof value.name === "string"
    && "quantity" in value
    && typeof value.quantity === "number"
    && Number.isFinite(value.quantity)
    && value.quantity > 0
    && "unit" in value
    && typeof value.unit === "string"
    && "unitPrice" in value
    && typeof value.unitPrice === "number"
    && Number.isFinite(value.unitPrice)
    && value.unitPrice >= 0
    && (!("unitCost" in value) || value.unitCost === null || (typeof value.unitCost === "number" && Number.isFinite(value.unitCost) && value.unitCost >= 0));
}

export function isOrder(value: unknown): value is Order {
  return typeof value === "object"
    && value !== null
    && "id" in value
    && typeof value.id === "string"
    && "customer" in value
    && typeof value.customer === "string"
    && "phone" in value
    && typeof value.phone === "string"
    && "time" in value
    && typeof value.time === "string"
    && (!("createdAt" in value) || (typeof value.createdAt === "string" && !Number.isNaN(Date.parse(value.createdAt))))
    && (!("databaseId" in value) || typeof value.databaseId === "string")
    && (!("paidAt" in value) || typeof value.paidAt === "string")
    && (!("paymentDueDate" in value) || typeof value.paymentDueDate === "string")
    && "items" in value
    && typeof value.items === "number"
    && Number.isFinite(value.items)
    && "subtotal" in value
    && typeof value.subtotal === "number"
    && Number.isFinite(value.subtotal)
    && "deliveryFee" in value
    && typeof value.deliveryFee === "number"
    && Number.isFinite(value.deliveryFee)
    && "total" in value
    && typeof value.total === "number"
    && Number.isFinite(value.total)
    && "status" in value
    && (value.status === "Recebido" || value.status === "Em preparo" || value.status === "Saiu para entrega" || value.status === "Pronto para retirada" || value.status === "Concluído" || value.status === "Cancelado")
    && "fulfillment" in value
    && (value.fulfillment === "Entrega" || value.fulfillment === "Retirada")
    && "address" in value
    && typeof value.address === "string"
    && "payment" in value
    && typeof value.payment === "string"
    && (!("receiptData" in value) || isReceiptData(value.receiptData))
    && (!("receiptName" in value) || typeof value.receiptName === "string")
    && "lines" in value
    && Array.isArray(value.lines)
    && value.lines.every(isOrderLine);
}

export function readProducts(tenantSlug: string): Product[] {
  try {
    const saved = readTenantStorage(PRODUCTS_STORAGE_KEY, tenantSlug);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Formato de catálogo inválido.");
    return parsed.filter(isProduct);
  } catch (error) {
    console.error("Não foi possível carregar o catálogo local.", error);
    return [];
  }
}

export function readOrders(tenantSlug: string): Order[] {
  try {
    const saved = readTenantStorage(ORDERS_STORAGE_KEY, tenantSlug);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Formato de pedidos inválido.");
    return parsed.filter(isOrder);
  } catch (error) {
    console.error("Não foi possível carregar os pedidos locais.", error);
    return [];
  }
}

export function isExpenseCategory(value: unknown): value is ExpenseCategory {
  return typeof value === "string" && value.trim().length > 0 && value.trim().length <= 60;
}

function isExpenseDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00`);
  if (Number.isNaN(date.getTime())) return false;
  return localDateValue(date) === value;
}

function isExpense(value: unknown): value is Expense {
  return typeof value === "object"
    && value !== null
    && "id" in value
    && typeof value.id === "string"
    && "description" in value
    && typeof value.description === "string"
    && value.description.trim().length > 0
    && "amount" in value
    && typeof value.amount === "number"
    && Number.isFinite(value.amount)
    && value.amount > 0
    && "date" in value
    && typeof value.date === "string"
    && isExpenseDate(value.date)
    && (!("dueDate" in value) || (typeof value.dueDate === "string" && isExpenseDate(value.dueDate)))
    && (!("status" in value) || value.status === "paid" || value.status === "pending")
    && "category" in value
    && isExpenseCategory(value.category);
}

export function readExpenses(tenantSlug: string): Expense[] {
  try {
    const saved = readTenantStorage(EXPENSES_STORAGE_KEY, tenantSlug);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Formato de despesas inválido.");
    return parsed.filter(isExpense).map((expense) => ({
      ...expense,
      dueDate: expense.dueDate || expense.date,
      status: expense.status ?? "paid",
    }));
  } catch (error) {
    console.error("Não foi possível carregar as despesas locais.", error);
    return [];
  }
}

export function localDateValue(date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isOffer(value: unknown): value is Offer {
  return typeof value === "object"
    && value !== null
    && "id" in value
    && typeof value.id === "string"
    && "productId" in value
    && typeof value.productId === "number"
    && Number.isInteger(value.productId)
    && "discountPercent" in value
    && typeof value.discountPercent === "number"
    && Number.isInteger(value.discountPercent)
    && value.discountPercent >= 1
    && value.discountPercent <= 90
    && "active" in value
    && typeof value.active === "boolean";
}

export function isFinancialTransaction(value: unknown): value is FinancialTransaction {
  return typeof value === "object"
    && value !== null
    && "id" in value
    && typeof value.id === "string"
    && value.id.length > 0
    && "kind" in value
    && (value.kind === "income" || value.kind === "expense" || value.kind === "adjustment")
    && "source" in value
    && (value.source === "order" || value.source === "expense" || value.source === "manual")
    && "description" in value
    && typeof value.description === "string"
    && "amount" in value
    && typeof value.amount === "number"
    && Number.isFinite(value.amount)
    && value.amount !== 0
    && "occurredOn" in value
    && typeof value.occurredOn === "string"
    && isExpenseDate(value.occurredOn)
    && "paymentMethod" in value
    && (value.paymentMethod === null || typeof value.paymentMethod === "string")
    && (!("reversesId" in value) || value.reversesId === null || typeof value.reversesId === "string");
}

export function readOffers(tenantSlug: string): Offer[] {
  try {
    const saved = readTenantStorage(OFFERS_STORAGE_KEY, tenantSlug);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Formato de ofertas inválido.");
    return parsed.filter(isOffer);
  } catch (error) {
    console.error("Não foi possível carregar as ofertas locais.", error);
    return [];
  }
}

export function readFinancialTransactions(tenantSlug: string): FinancialTransaction[] {
  try {
    const saved = readTenantStorage(FINANCIAL_TRANSACTIONS_STORAGE_KEY, tenantSlug);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Formato de movimentações financeiras inválido.");
    return parsed.filter(isFinancialTransaction);
  } catch (error) {
    console.error("Não foi possível carregar as movimentações financeiras locais.", error);
    return [];
  }
}

export function readClearedFinancialTransactionIds(tenantSlug: string): string[] {
  try {
    const saved = readTenantStorage(FINANCIAL_TRANSACTION_CLEARS_STORAGE_KEY, tenantSlug);
    if (!saved) return [];
    const parsed: unknown = JSON.parse(saved);
    if (!Array.isArray(parsed)) throw new Error("Formato de histórico do caixa inválido.");
    return [...new Set(parsed.filter((value): value is string => typeof value === "string" && value.length > 0))];
  } catch (error) {
    console.error("Não foi possível carregar o histórico local do caixa.", error);
    return [];
  }
}

export function offerForProduct(productId: number, offers: Offer[]): Offer | undefined {
  return offers.find((offer) => offer.productId === productId && offer.active);
}

export function currentProductPrice(product: Product, offers: Offer[]): number {
  const offer = offerForProduct(product.id, offers);
  if (!offer) return product.price;
  return Math.round(product.price * (100 - offer.discountPercent)) / 100;
}

export function readDeliveryFee(tenantSlug: string): number {
  try {
    const storedFee = readTenantStorage(DELIVERY_FEE_STORAGE_KEY, tenantSlug);
    if (storedFee !== null) {
      const saved = Number(storedFee);
      if (Number.isFinite(saved) && saved >= 0) return saved;
    }
  } catch (error) {
    console.error("Não foi possível carregar a taxa de entrega local.", error);
  }
  return 5;
}

export function readFreeDelivery(tenantSlug: string): boolean {
  try {
    const saved = readTenantStorage(FREE_DELIVERY_STORAGE_KEY, tenantSlug);
    if (saved !== null) return saved === "true";
    return readDeliveryFee(tenantSlug) === 0;
  } catch (error) {
    console.error("Não foi possível carregar a opção de entrega grátis.", error);
    return false;
  }
}

export function readStoreSettings(tenantSlug: string): StoreSettings {
  const defaults = tenantSlug === DEFAULT_TENANT_SLUG
    ? DEFAULT_STORE_SETTINGS
    : { ...DEFAULT_STORE_SETTINGS, name: storeNameFromSlug(tenantSlug) };
  try {
    const saved = readTenantStorage(STORE_SETTINGS_STORAGE_KEY, tenantSlug);
    if (!saved) return defaults;
    const parsed: unknown = JSON.parse(saved);
    if (typeof parsed !== "object" || parsed === null) throw new Error("Formato de configurações inválido.");
    const settings = parsed as Partial<StoreSettings>;
    return {
      name: typeof settings.name === "string" ? settings.name : defaults.name,
      description: typeof settings.description === "string" ? settings.description : defaults.description,
      whatsapp: typeof settings.whatsapp === "string" ? settings.whatsapp : defaults.whatsapp,
      pixKey: typeof settings.pixKey === "string" ? settings.pixKey : defaults.pixKey,
      openingHours: typeof settings.openingHours === "string" ? settings.openingHours : defaults.openingHours,
    };
  } catch (error) {
    console.error("Não foi possível carregar as configurações locais da loja.", error);
    return defaults;
  }
}

export function storeInitial(name: string): string {
  return name.trim().charAt(0).toLocaleUpperCase("pt-BR") || "F";
}

export function isOrderFromToday(order: Order, today = new Date()): boolean {
  if (!order.createdAt) return false;
  const createdAt = new Date(order.createdAt);
  return !Number.isNaN(createdAt.getTime())
    && createdAt.getFullYear() === today.getFullYear()
    && createdAt.getMonth() === today.getMonth()
    && createdAt.getDate() === today.getDate();
}

export function orderDateTimeLabel(order: Order, today = new Date()): string {
  if (!order.createdAt) return order.time;
  const createdAt = new Date(order.createdAt);
  if (Number.isNaN(createdAt.getTime())) return order.time;
  const dateLabel = isOrderFromToday(order, today)
    ? "Hoje"
    : new Intl.DateTimeFormat("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric" }).format(createdAt);
  const timeLabel = new Intl.DateTimeFormat("pt-BR", { hour: "2-digit", minute: "2-digit" }).format(createdAt);
  return `${dateLabel} às ${timeLabel}`;
}

export function rankSoldProducts(orders: Order[]): SoldProduct[] {
  const totals = orders.flatMap((order) => order.lines).reduce((result, line) => {
    const key = `${line.name}|${line.unit}`;
    const current = result.get(key) ?? { name: line.name, unit: line.unit, quantity: 0, revenue: 0 };
    result.set(key, {
      ...current,
      quantity: current.quantity + line.quantity,
      revenue: current.revenue + line.quantity * line.unitPrice,
    });
    return result;
  }, new Map<string, SoldProduct>());
  return [...totals.values()].sort((first, second) => second.quantity - first.quantity);
}
