export class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function getCorsHeaders(origin: string | null): Record<string, string> {
  const allowedOrigin = origin === Deno.env.get("APP_ORIGIN") || origin === "http://localhost:5173"
    ? origin
    : "null";
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

export function assertAllowedOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  if (!origin) throw new HttpError(403, "Origem da solicitação não autorizada.");

  const configuredOrigin = Deno.env.get("APP_ORIGIN");
  const allowedOrigins = new Set([configuredOrigin, "http://localhost:5173"].filter(Boolean));
  if (!allowedOrigins.has(origin)) {
    throw new HttpError(403, "Origem da solicitação não autorizada.");
  }
}

export function requireEnvironment(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new HttpError(500, `A configuração ${name} está ausente no Supabase.`);
  return value;
}

function getSupabaseApiKey(type: "publishable" | "secret"): string {
  const legacyName = type === "publishable" ? "SUPABASE_ANON_KEY" : "SUPABASE_SERVICE_ROLE_KEY";
  const legacyKey = Deno.env.get(legacyName);
  if (legacyKey) return legacyKey;

  const keySetName = type === "publishable" ? "SUPABASE_PUBLISHABLE_KEYS" : "SUPABASE_SECRET_KEYS";
  const keySetValue = Deno.env.get(keySetName);
  if (!keySetValue) {
    throw new HttpError(500, `A chave Supabase ${type} não está disponível na Edge Function.`);
  }
  let keySet: unknown;
  try {
    keySet = JSON.parse(keySetValue);
  } catch {
    throw new HttpError(500, `A configuração ${keySetName} do Supabase é inválida.`);
  }
  if (!isRecord(keySet) || typeof keySet.default !== "string" || !keySet.default) {
    throw new HttpError(500, `A configuração ${keySetName} do Supabase não contém uma chave padrão.`);
  }
  return keySet.default;
}

export async function getAuthenticatedUser(request: Request): Promise<{ id: string; email: string }> {
  const authorization = request.headers.get("authorization");
  if (!authorization?.startsWith("Bearer ")) {
    throw new HttpError(401, "Entre na sua conta para continuar.");
  }

  const supabaseUrl = requireEnvironment("SUPABASE_URL");
  const anonKey = getSupabaseApiKey("publishable");
  const response = await fetch(`${supabaseUrl}/auth/v1/user`, {
    headers: {
      apikey: anonKey,
      authorization,
    },
  });
  if (!response.ok) throw new HttpError(401, "Sua sessão expirou. Entre novamente.");

  const user: unknown = await response.json();
  if (!isRecord(user) || typeof user.id !== "string" || typeof user.email !== "string") {
    throw new HttpError(401, "Não foi possível validar sua conta.");
  }
  return { id: user.id, email: user.email };
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function redactProviderText(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email redacted]")
    .slice(0, 300);
}

function providerErrorSummary(value: unknown): Record<string, unknown> | null {
  if (!isRecord(value)) return null;
  const causes = Array.isArray(value.cause)
    ? value.cause.slice(0, 5).filter(isRecord).map((cause) => ({
      code: typeof cause.code === "string" || typeof cause.code === "number"
        ? String(cause.code)
        : undefined,
      description: redactProviderText(cause.description),
    }))
    : [];
  return {
    error: redactProviderText(value.error),
    message: redactProviderText(value.message),
    causes,
  };
}

export function serviceHeaders(prefer?: string): Headers {
  const serviceKey = getSupabaseApiKey("secret");
  const headers = new Headers({
    apikey: serviceKey,
    authorization: `Bearer ${serviceKey}`,
    "content-type": "application/json",
  });
  if (prefer) headers.set("Prefer", prefer);
  return headers;
}

export async function subscriptionApiRequest(path: string, init?: RequestInit): Promise<unknown> {
  const accessToken = requireEnvironment("MERCADOPAGO_ACCESS_TOKEN");
  const headers = new Headers({
    authorization: `Bearer ${accessToken}`,
    "content-type": "application/json",
  });
  new Headers(init?.headers).forEach((value, key) => headers.set(key, value));
  const response = await fetch(`https://api.mercadopago.com${path}`, {
    ...init,
    headers,
  });
  const responseBody: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    console.error("Mercado Pago request failed.", {
      status: response.status,
      details: providerErrorSummary(responseBody),
    });
    throw new HttpError(502, "O Mercado Pago não conseguiu processar a solicitação. Tente novamente.");
  }
  return responseBody;
}

export function jsonResponse(
  request: Request,
  body: Record<string, unknown>,
  status = 200,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...getCorsHeaders(request.headers.get("origin")),
      "content-type": "application/json",
    },
  });
}

export function errorResponse(request: Request, error: unknown): Response {
  if (error instanceof HttpError) {
    return jsonResponse(request, { error: error.message }, error.status);
  }
  console.error("Subscription function failed.", error);
  return jsonResponse(request, { error: "Não foi possível concluir a operação. Tente novamente." }, 500);
}
