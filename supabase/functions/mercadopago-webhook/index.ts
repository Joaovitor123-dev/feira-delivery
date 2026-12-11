import {
  errorResponse,
  getCorsHeaders,
  HttpError,
  isRecord,
  jsonResponse,
  requireEnvironment,
  serviceHeaders,
  subscriptionApiRequest,
} from "../_shared/mercadopago.ts";

type ProviderSubscription = {
  id: string;
  external_reference: string;
  status: string;
  init_point?: string;
  sandbox_init_point?: string;
};

function isProviderSubscription(value: unknown): value is ProviderSubscription {
  return isRecord(value)
    && typeof value.id === "string"
    && typeof value.external_reference === "string"
    && typeof value.status === "string";
}

function toHex(bytes: ArrayBuffer): string {
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}

function constantTimeEquals(left: string, right: string): boolean {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left.charCodeAt(index) ^ right.charCodeAt(index);
  }
  return difference === 0;
}

async function verifySignature(request: Request, dataId: string): Promise<void> {
  const signatureHeader = request.headers.get("x-signature");
  const requestId = request.headers.get("x-request-id");
  if (!signatureHeader || !requestId) throw new HttpError(401, "Assinatura da notificação ausente.");

  const fields = new Map<string, string>();
  for (const part of signatureHeader.split(",")) {
    const separator = part.indexOf("=");
    if (separator < 0) {
      fields.set(part.trim(), "");
    } else {
      fields.set(part.slice(0, separator).trim(), part.slice(separator + 1).trim());
    }
  }
  const timestamp = fields.get("ts");
  const receivedSignature = fields.get("v1");
  if (!timestamp || !receivedSignature) throw new HttpError(401, "Assinatura da notificação inválida.");

  const manifest = `id:${dataId.toLowerCase()};request-id:${requestId};ts:${timestamp};`;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(requireEnvironment("MERCADOPAGO_WEBHOOK_SECRET")),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(manifest));
  if (!constantTimeEquals(toHex(digest), receivedSignature.toLowerCase())) {
    throw new HttpError(401, "Assinatura da notificação inválida.");
  }
}

async function getProviderSubscription(id: string): Promise<ProviderSubscription> {
  const value = await subscriptionApiRequest(`/preapproval/${encodeURIComponent(id)}`);
  if (!isProviderSubscription(value)) {
    throw new HttpError(502, "O Mercado Pago retornou uma assinatura inválida.");
  }
  return value;
}

async function upsertSubscription(
  subscription: ProviderSubscription,
  lastPaymentStatus?: string | null,
): Promise<void> {
  const [ownerId, attemptId, ...extraReferenceParts] = subscription.external_reference.split(":");
  const isUuid = (value: string | undefined) => typeof value === "string"
    && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
  if (!isUuid(ownerId) || !isUuid(attemptId) || extraReferenceParts.length > 0) {
    throw new HttpError(400, "A assinatura não está vinculada a uma conta válida.");
  }

  const url = new URL(`${requireEnvironment("SUPABASE_URL")}/rest/v1/owner_subscriptions`);
  url.searchParams.set("mp_preapproval_id", `eq.${subscription.id}`);
  url.searchParams.set("select", "id");
  url.searchParams.set("limit", "1");
  const lookup = await fetch(url, { headers: serviceHeaders() });
  if (!lookup.ok) throw new HttpError(500, "Não foi possível consultar a assinatura no banco.");
  const rows: unknown = await lookup.json();
  if (!Array.isArray(rows)) throw new HttpError(500, "O banco retornou dados inválidos.");

  const values: Record<string, unknown> = {
    owner_id: ownerId,
    mp_preapproval_id: subscription.id,
    status: subscription.status,
    updated_at: new Date().toISOString(),
  };
  if (lastPaymentStatus !== undefined) values.last_payment_status = lastPaymentStatus;
  if (typeof subscription.sandbox_init_point === "string") {
    values.checkout_url = subscription.sandbox_init_point;
  } else if (typeof subscription.init_point === "string") {
    values.checkout_url = subscription.init_point;
  }

  let subscriptionRowId = rows.length > 0 && isRecord(rows[0]) && typeof rows[0].id === "string"
    ? rows[0].id
    : null;
  if (!subscriptionRowId) {
    const attemptUrl = new URL(`${requireEnvironment("SUPABASE_URL")}/rest/v1/owner_subscriptions`);
    attemptUrl.searchParams.set("id", `eq.${attemptId}`);
    attemptUrl.searchParams.set("select", "id");
    attemptUrl.searchParams.set("limit", "1");
    const attemptLookup = await fetch(attemptUrl, { headers: serviceHeaders() });
    if (!attemptLookup.ok) throw new HttpError(500, "Não foi possível consultar a tentativa no banco.");
    const attemptRows: unknown = await attemptLookup.json();
    if (!Array.isArray(attemptRows)) throw new HttpError(500, "O banco retornou dados inválidos.");
    if (attemptRows.length > 0 && isRecord(attemptRows[0]) && typeof attemptRows[0].id === "string") {
      subscriptionRowId = attemptRows[0].id;
    }
  }

  if (subscriptionRowId) {
    const updateUrl = new URL(`${requireEnvironment("SUPABASE_URL")}/rest/v1/owner_subscriptions`);
    updateUrl.searchParams.set("id", `eq.${subscriptionRowId}`);
    const update = await fetch(updateUrl, {
      method: "PATCH",
      headers: serviceHeaders("return=minimal"),
      body: JSON.stringify(values),
    });
    if (!update.ok) throw new HttpError(500, "Não foi possível atualizar a assinatura no banco.");
    return;
  }

  const insert = await fetch(`${requireEnvironment("SUPABASE_URL")}/rest/v1/owner_subscriptions`, {
    method: "POST",
    headers: serviceHeaders("return=minimal"),
    body: JSON.stringify({ ...values, id: attemptId }),
  });
  if (!insert.ok) throw new HttpError(500, "Não foi possível registrar a assinatura no banco.");
}

async function getAuthorizedPaymentStatus(paymentId: string): Promise<{ preapprovalId: string; status: string }> {
  const value = await subscriptionApiRequest(`/authorized_payments/${encodeURIComponent(paymentId)}`);
  if (!isRecord(value)
    || typeof value.preapproval_id !== "string") {
    throw new HttpError(502, "O Mercado Pago retornou uma fatura inválida.");
  }
  let status = "pending";
  if (isRecord(value.payment) && typeof value.payment.status === "string") {
    status = value.payment.status;
  } else if (value.summarized === "paid") {
    status = "approved";
  } else if (typeof value.summarized === "string") {
    status = value.summarized;
  } else if (typeof value.status === "string") {
    status = value.status;
  }
  return { preapprovalId: value.preapproval_id, status };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: getCorsHeaders(request.headers.get("origin")) });
  }
  if (request.method !== "POST") return jsonResponse(request, { error: "Método não permitido." }, 405);

  try {
    const payload: unknown = await request.json();
    if (!isRecord(payload)) throw new HttpError(400, "Notificação inválida.");
    const query = new URL(request.url).searchParams;
    const rawDataId = isRecord(payload.data) && typeof payload.data.id === "string"
      ? payload.data.id
      : query.get("data.id");
    if (!rawDataId || !/^[A-Za-z0-9_-]+$/.test(rawDataId)) {
      throw new HttpError(400, "Identificador de notificação inválido.");
    }
    await verifySignature(request, rawDataId);

    const eventType = typeof payload.type === "string"
      ? payload.type
      : query.get("type") ?? query.get("topic") ?? "";
    if (eventType === "subscription_preapproval") {
      await upsertSubscription(await getProviderSubscription(rawDataId));
      return jsonResponse(request, { received: true });
    }
    if (eventType === "subscription_authorized_payment") {
      const payment = await getAuthorizedPaymentStatus(rawDataId);
      const subscription = await getProviderSubscription(payment.preapprovalId);
      await upsertSubscription(subscription, payment.status);
      return jsonResponse(request, { received: true });
    }
    return jsonResponse(request, { received: true, ignored: true });
  } catch (error) {
    return errorResponse(request, error);
  }
});
