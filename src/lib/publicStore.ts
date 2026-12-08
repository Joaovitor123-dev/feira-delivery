import type { Offer, Order, Product, StoreSettings } from "./storeData";
import { isOffer, isOrder, isProduct } from "./storeData";

export type PublicStorefrontData = {
  products: Product[];
  offers: Offer[];
  settings: StoreSettings;
  deliveryFee: number;
  freeDelivery: boolean;
};

export type PublicOrderDetails = {
  customer: string;
  phone: string;
  fulfillment: "Entrega" | "Retirada";
  address: string;
  payment: string;
  receiptData?: string;
  receiptName?: string;
  lines: { productId: number; quantity: number }[];
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

async function invokePublicRpc(functionName: string, args: Record<string, unknown>): Promise<unknown> {
  const projectUrl = import.meta.env.VITE_SUPABASE_URL;
  const publicKey = import.meta.env.VITE_SUPABASE_ANON_KEY;
  if (!projectUrl || !publicKey) throw new Error("A conexão com o Supabase não está configurada.");

  const response = await fetch(`${projectUrl.replace(/\/$/, "")}/rest/v1/rpc/${functionName}`, {
    method: "POST",
    headers: {
      apikey: publicKey,
      Authorization: `Bearer ${publicKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(args),
  });
  const responseBody = await response.text();
  if (!response.ok) {
    throw new Error(`A função ${functionName} do Supabase respondeu ${response.status}: ${responseBody.slice(0, 500)}`);
  }
  try {
    return JSON.parse(responseBody) as unknown;
  } catch (error) {
    throw new Error("O Supabase retornou uma resposta inválida.", { cause: error });
  }
}

function parseStoreSettings(value: unknown): StoreSettings {
  if (!isRecord(value)
    || typeof value.name !== "string"
    || typeof value.description !== "string"
    || typeof value.whatsapp !== "string"
    || typeof value.pixKey !== "string"
    || typeof value.openingHours !== "string") {
    throw new Error("As configurações públicas da loja estão inválidas.");
  }
  return {
    name: value.name,
    description: value.description,
    whatsapp: value.whatsapp,
    pixKey: value.pixKey,
    openingHours: value.openingHours,
  };
}

function parseProduct(value: unknown): Product {
  if (!isRecord(value)) throw new Error("O catálogo público contém um produto inválido.");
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
  };
  if (!isProduct(product)) throw new Error("O catálogo público contém um produto inválido.");
  return product;
}

function parseOffer(value: unknown): Offer {
  if (!isRecord(value)) throw new Error("As ofertas públicas da loja estão inválidas.");
  const offer = {
    id: value.id,
    productId: Number(value.productId),
    discountPercent: Number(value.discountPercent),
    active: value.active,
  };
  if (!isOffer(offer)) throw new Error("As ofertas públicas da loja estão inválidas.");
  return offer;
}

export async function fetchPublicStorefront(storeSlug: string): Promise<PublicStorefrontData> {
  const data = await invokePublicRpc("get_public_storefront", {
    p_store_slug: storeSlug,
  });
  if (!isRecord(data) || !Array.isArray(data.products) || !Array.isArray(data.offers)) {
    throw new Error("A vitrine pública não foi encontrada ou retornou dados inválidos.");
  }

  const deliveryFee = Number(data.deliveryFee);
  if (!Number.isFinite(deliveryFee) || deliveryFee < 0 || typeof data.freeDelivery !== "boolean") {
    throw new Error("As opções de entrega da loja estão inválidas.");
  }

  return {
    products: data.products.map(parseProduct),
    offers: data.offers.map(parseOffer),
    settings: parseStoreSettings(data.settings),
    deliveryFee,
    freeDelivery: data.freeDelivery,
  };
}

export async function createPublicOrder(storeSlug: string, details: PublicOrderDetails): Promise<Order> {
  const data = await invokePublicRpc("create_public_order", {
    p_store_slug: storeSlug,
    p_customer: details.customer,
    p_phone: details.phone,
    p_fulfillment: details.fulfillment,
    p_address: details.address,
    p_payment: details.payment,
    p_receipt_data: details.receiptData ?? null,
    p_receipt_name: details.receiptName ?? null,
    p_lines: details.lines.map((line) => ({
      product_id: line.productId,
      quantity: line.quantity,
    })),
  });
  if (!isRecord(data)) throw new Error("O pedido foi criado, mas a confirmação retornou dados inválidos.");
  const normalizedOrder = { ...data };
  if (normalizedOrder.receiptData === null) delete normalizedOrder.receiptData;
  if (normalizedOrder.receiptName === null) delete normalizedOrder.receiptName;
  if (!isOrder(normalizedOrder)) throw new Error("O pedido foi criado, mas a confirmação retornou dados inválidos.");
  return normalizedOrder;
}

export async function fetchPublicOrder(storeSlug: string, displayId: string, phone: string): Promise<Order | null> {
  const data = await invokePublicRpc("get_public_order", {
    p_store_slug: storeSlug,
    p_display_id: displayId,
    p_phone: phone,
  });
  if (data === null) return null;
  return parsePublicOrder(data, "", phone);
}

export async function fetchPublicOrdersByCustomer(storeSlug: string, customerName: string, phone: string): Promise<Order[]> {
  const data = await invokePublicRpc("get_public_orders_by_customer", {
    p_store_slug: storeSlug,
    p_customer_name: customerName,
    p_phone: phone,
  });
  if (!Array.isArray(data)) throw new Error("A consulta de pedidos retornou uma resposta inválida.");
  return data.map((order) => parsePublicOrder(order, customerName, phone));
}

function parsePublicOrder(data: unknown, customerName: string, phone: string): Order {
  if (!isRecord(data)) throw new Error("O pedido retornado pelo Supabase é inválido.");
  const order = {
    ...data,
    customer: customerName,
    phone,
    address: "",
  };
  if (!isOrder(order)) throw new Error("O pedido retornado pelo Supabase é inválido.");
  return order;
}

export async function cancelPublicOrder(storeSlug: string, displayId: string, phone: string): Promise<boolean> {
  const data = await invokePublicRpc("cancel_public_order", {
    p_store_slug: storeSlug,
    p_display_id: displayId,
    p_phone: phone,
  });
  if (typeof data !== "boolean") throw new Error("A resposta do cancelamento do pedido é inválida.");
  return data;
}
