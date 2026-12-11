import {
  assertAllowedOrigin,
  errorResponse,
  getCorsHeaders,
  getAuthenticatedUser,
  HttpError,
  isRecord,
  jsonResponse,
  requireEnvironment,
  serviceHeaders,
  subscriptionApiRequest,
} from "../_shared/mercadopago.ts";

type OwnerSubscription = {
  id: string;
  mp_preapproval_id: string | null;
  status: string;
  last_payment_status: string | null;
  checkout_url: string | null;
};

function isOwnerSubscription(value: unknown): value is OwnerSubscription {
  return isRecord(value)
    && typeof value.id === "string"
    && (typeof value.mp_preapproval_id === "string" || value.mp_preapproval_id === null)
    && typeof value.status === "string"
    && (typeof value.last_payment_status === "string" || value.last_payment_status === null)
    && (typeof value.checkout_url === "string" || value.checkout_url === null);
}

async function getOwnerSubscriptions(
  ownerId: string,
  status: "authorized" | "pending",
): Promise<OwnerSubscription[]> {
  const url = new URL(`${requireEnvironment("SUPABASE_URL")}/rest/v1/owner_subscriptions`);
  url.searchParams.set("owner_id", `eq.${ownerId}`);
  url.searchParams.set("status", `eq.${status}`);
  url.searchParams.set("select", "id,mp_preapproval_id,status,last_payment_status,checkout_url");
  url.searchParams.set("order", "created_at.desc");
  url.searchParams.set("limit", "1");
  if (status === "authorized") {
    url.searchParams.set("or", "(last_payment_status.is.null,last_payment_status.eq.approved)");
  }
  const response = await fetch(url, { headers: serviceHeaders() });
  if (!response.ok) throw new HttpError(500, "Não foi possível consultar a assinatura no banco.");
  const rows: unknown = await response.json();
  if (!Array.isArray(rows) || !rows.every(isOwnerSubscription)) {
    throw new HttpError(500, "O banco retornou dados de assinatura inválidos.");
  }
  return rows;
}

async function updateSubscription(
  id: string,
  values: Record<string, unknown>,
  onlyWithoutProviderId = false,
): Promise<void> {
  const url = new URL(`${requireEnvironment("SUPABASE_URL")}/rest/v1/owner_subscriptions`);
  url.searchParams.set("id", `eq.${id}`);
  if (onlyWithoutProviderId) url.searchParams.set("mp_preapproval_id", "is.null");
  const response = await fetch(url, {
    method: "PATCH",
    headers: serviceHeaders("return=minimal"),
    body: JSON.stringify({ ...values, updated_at: new Date().toISOString() }),
  });
  if (!response.ok) throw new HttpError(500, "Não foi possível atualizar a assinatura no banco.");
}

async function removeSubscription(id: string): Promise<void> {
  const url = new URL(`${requireEnvironment("SUPABASE_URL")}/rest/v1/owner_subscriptions`);
  url.searchParams.set("id", `eq.${id}`);
  url.searchParams.set("mp_preapproval_id", "is.null");
  const response = await fetch(url, { method: "DELETE", headers: serviceHeaders() });
  if (!response.ok) throw new HttpError(500, "Não foi possível limpar a tentativa de assinatura.");
}

function validateCheckoutUrl(value: unknown): string {
  if (typeof value !== "string") throw new HttpError(502, "O Mercado Pago não retornou o link da assinatura.");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new HttpError(502, "O Mercado Pago retornou um link de assinatura inválido.");
  }
  const allowedHost = ["mercadopago.com.br", "mercadopago.com", "mercadolivre.com.br", "mercadolibre.com"]
    .some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
  if (url.protocol !== "https:" || !allowedHost) {
    throw new HttpError(502, "O Mercado Pago retornou um link de assinatura inválido.");
  }
  return url.toString();
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: getCorsHeaders(request.headers.get("origin")) });
  }
  if (request.method !== "POST") {
    return jsonResponse(request, { error: "Método não permitido." }, 405);
  }

  try {
    assertAllowedOrigin(request);
    const user = await getAuthenticatedUser(request);
    const [activeSubscriptions, pendingSubscriptions] = await Promise.all([
      getOwnerSubscriptions(user.id, "authorized"),
      getOwnerSubscriptions(user.id, "pending"),
    ]);
    if (activeSubscriptions.length > 0) {
      throw new HttpError(409, "Sua assinatura já está ativa.");
    }

    const pendingSubscription = pendingSubscriptions[0];
    if (pendingSubscription && (!pendingSubscription.mp_preapproval_id || !pendingSubscription.checkout_url)) {
      throw new HttpError(409, "Sua tentativa de assinatura já está sendo preparada. Aguarde um instante e tente novamente.");
    }
    if (pendingSubscription?.mp_preapproval_id && pendingSubscription.checkout_url) {
      const current = await subscriptionApiRequest(
        `/preapproval/${encodeURIComponent(pendingSubscription.mp_preapproval_id)}`,
      );
      if (isRecord(current) && current.status === "pending") {
        return jsonResponse(request, { checkoutUrl: validateCheckoutUrl(pendingSubscription.checkout_url) });
      }
      if (isRecord(current) && typeof current.status === "string") {
        await updateSubscription(pendingSubscription.id, { status: current.status });
        if (current.status === "authorized") {
          throw new HttpError(409, "Sua assinatura já está ativa.");
        }
      }
    }

    const amountValue = requireEnvironment("BILLING_MONTHLY_AMOUNT");
    const amount = Number(amountValue);
    if (!/^\d+(?:\.\d{1,2})?$/.test(amountValue) || !Number.isFinite(amount) || amount <= 0) {
      throw new HttpError(500, "O valor mensal configurado para a assinatura é inválido.");
    }

    const testPayerEmail = Deno.env.get("MERCADOPAGO_TEST_PAYER_EMAIL");
    if (testPayerEmail !== undefined && !testPayerEmail.trim()) {
      throw new HttpError(500, "O e-mail do comprador de teste configurado no Supabase está vazio.");
    }
    const payerEmail = testPayerEmail?.trim() || user.email;
    const returnUrl = requireEnvironment("APP_RETURN_URL");
    const placeholderResponse = await fetch(`${requireEnvironment("SUPABASE_URL")}/rest/v1/owner_subscriptions`, {
      method: "POST",
      headers: serviceHeaders("return=representation"),
      body: JSON.stringify({ owner_id: user.id, status: "pending" }),
    });
    if (!placeholderResponse.ok) {
      throw new HttpError(500, "Não foi possível preparar a assinatura no banco.");
    }
    const placeholderRows: unknown = await placeholderResponse.json();
    if (!Array.isArray(placeholderRows) || !isOwnerSubscription(placeholderRows[0])) {
      throw new HttpError(500, "O banco não confirmou a preparação da assinatura.");
    }
    const placeholder = placeholderRows[0];

    try {
      const result = await subscriptionApiRequest("/preapproval", {
        method: "POST",
        body: JSON.stringify({
          reason: "Feira Delivery - acesso mensal ao painel",
          external_reference: `${user.id}:${placeholder.id}`,
          payer_email: payerEmail,
          auto_recurring: {
            frequency: 1,
            frequency_type: "months",
            transaction_amount: amount,
            currency_id: "BRL",
          },
          back_url: returnUrl,
          status: "pending",
        }),
      });
      if (!isRecord(result) || typeof result.id !== "string" || typeof result.status !== "string") {
        throw new HttpError(502, "O Mercado Pago retornou dados inválidos para a assinatura.");
      }
      const checkoutUrl = validateCheckoutUrl(result.sandbox_init_point ?? result.init_point);
      await updateSubscription(placeholder.id, {
        mp_preapproval_id: result.id,
        status: result.status,
        checkout_url: checkoutUrl,
      }, true);
      return jsonResponse(request, { checkoutUrl });
    } catch (error) {
      await removeSubscription(placeholder.id);
      throw error;
    }
  } catch (error) {
    return errorResponse(request, error);
  }
});
