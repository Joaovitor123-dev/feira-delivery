import { supabase } from "./supabase";

function requireSupabase() {
  if (!supabase) throw new Error("A conexão com o Supabase não está configurada.");
  return supabase;
}

export async function hasActiveSubscription(): Promise<boolean> {
  const { data, error } = await requireSupabase()
    .from("owner_subscriptions")
    .select("status")
    .eq("status", "authorized")
    .or("last_payment_status.is.null,last_payment_status.eq.approved")
    .limit(1)
    .maybeSingle();
  if (error) {
    throw new Error(`Não foi possível verificar a assinatura: ${error.message}`);
  }
  return data !== null;
}

export async function createSubscriptionCheckout(): Promise<string> {
  const { data, error } = await requireSupabase().functions.invoke("create-subscription", {
    body: {},
  });
  if (error) {
    throw new Error(error.message || "Não foi possível iniciar a assinatura.");
  }
  if (typeof data !== "object" || data === null || !("checkoutUrl" in data)
    || typeof data.checkoutUrl !== "string") {
    throw new Error("O servidor não retornou o link seguro do Mercado Pago.");
  }

  let url: URL;
  try {
    url = new URL(data.checkoutUrl);
  } catch {
    throw new Error("O servidor retornou um link de pagamento inválido.");
  }
  const allowedHost = ["mercadopago.com.br", "mercadopago.com", "mercadolivre.com.br", "mercadolibre.com"]
    .some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  if (url.protocol !== "https:" || !allowedHost) {
    throw new Error("O servidor retornou um link de pagamento inválido.");
  }
  return url.toString();
}
