/**
 * Supabase Edge Function: создание платежа ЮKassa v3 через СБП (QR в модалке, без редиректа).
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const YOOKASSA_PAYMENTS_URL = "https://api.yookassa.ru/v3/payments";
const DESCRIPTION = "Благотворительные пожертвования";

function getAllowedOrigin(req: Request): string {
  const siteUrl = (Deno.env.get("SITE_URL") || "https://fond-urakhinskogo.ru").trim().replace(/\/+$/, "");
  const origin = req.headers.get("origin") || "";
  if (origin === siteUrl || origin === "https://fond-urakhinskogo.ru") {
    return origin;
  }
  return siteUrl;
}

function corsHeaders(req: Request): Record<string, string> {
  const allowOrigin = getAllowedOrigin(req);
  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(req: Request, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), "Content-Type": "application/json" },
  });
}

function basicAuth(): string {
  const shopId = Deno.env.get("YOOKASSA_SHOP_ID");
  const secretKey = Deno.env.get("YOOKASSA_SECRET_KEY");
  if (!shopId || !secretKey) {
    throw new Error("YOOKASSA_SHOP_ID / YOOKASSA_SECRET_KEY are not configured");
  }
  return `Basic ${btoa(`${shopId}:${secretKey}`)}`;
}

function cleanString(value: unknown, maxLength: number): string {
  return String(value ?? "")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .trim()
    .slice(0, maxLength);
}

function paymentMethod(): "sbp" | "bank_card" {
  const configured = (Deno.env.get("YOOKASSA_PAYMENT_METHOD") || "sbp").trim().toLowerCase();
  return configured === "bank_card" ? "bank_card" : "sbp";
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders(req) });
  }

  if (req.method !== "POST") {
    return json(req, { error: "method_not_allowed" }, 405);
  }

  try {
    let body: Record<string, unknown>;
    try {
      body = await req.json() as Record<string, unknown>;
    } catch {
      return json(req, { error: "invalid_json" }, 400);
    }



    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount < 10 || amount > 1_000_000) {
      return json(req, { error: "invalid_amount" }, 400);
    }

    const value = amount.toFixed(2);
    const donorName = cleanString(body?.donor_name, 80) || "Перевод через СБП";
    const comment = cleanString(body?.comment, 200);
    const auth = basicAuth();
    // Клиент присылает ключ, чтобы авто-повтор запроса не создал второй платёж.
    const requestedKey = cleanString(body?.idempotency_key, 64);
    const idempotenceKey = /^[A-Za-z0-9._:-]{8,64}$/.test(requestedKey)
      ? requestedKey
      : crypto.randomUUID();

    // ЮKassa иногда отвечает долго. Ограничиваем ожидание, чтобы мобильный
    // браузер не висел на «Создаём платёж…» бесконечно.
    const providerController = new AbortController();
    const providerTimer = setTimeout(() => {
      try { providerController.abort(); } catch { /* ignore */ }
    }, 15000);
    const providerResponse = await fetch(YOOKASSA_PAYMENTS_URL, {
      method: "POST",
      headers: {
        Authorization: auth,
        "Idempotence-Key": idempotenceKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: { value, currency: "RUB" },
        capture: true,
        payment_method_data: { type: paymentMethod() },
        confirmation: { type: "qr" },
        description: DESCRIPTION,
        metadata: { donor_name: donorName, comment },
      }),
      signal: providerController.signal,
    }).finally(() => clearTimeout(providerTimer));

    if (!providerResponse.ok) {
      const text = await providerResponse.text().catch(() => "");
      console.error("[yookassa] create failed", providerResponse.status, text.slice(0, 500));
      return json(req, { error: "payment_provider_error" }, 502);
    }

    const payment = await providerResponse.json() as Record<string, any>;
    // НСПК может вернуть http:// — принудительно переводим в https://,
    // иначе телефоны показывают предупреждение «Небезопасный сайт».
    const confirmationData = String(payment?.confirmation?.confirmation_data || "").replace(/^http:\/\//i, "https://");
    if (!payment?.id || !confirmationData) {
      console.error("[yookassa] unexpected payment payload", JSON.stringify(payment).slice(0, 500));
      return json(req, { error: "invalid_payment_response" }, 502);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!supabaseUrl || !serviceRoleKey) {
      console.error("[yookassa] Supabase service role is not configured");
      return json(req, { error: "server_misconfigured" }, 500);
    }

    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    // Черновик платежа: фронт опрашивает эту строку, а по таблице видно,
    // дошёл ли запрос до сервера на конкретном устройстве. Ошибка записи
    // не должна ломать оплату — webhook всё равно создаст строку.
    const draft = {
      payment_id: String(payment.id),
      status: String(payment.status ?? "pending"),
      paid: false,
      amount,
      currency: "RUB",
      donor_name: donorName,
      comment,
      description: DESCRIPTION,
      confirmation_url: confirmationData,
      metadata: { donor_name: donorName, comment },
      raw: payment,
    };
    const { error: draftError } = await supabase
      .from("yookassa_payments")
      .upsert(draft, { onConflict: "payment_id" });
    if (draftError) {
      console.warn("[yookassa] draft upsert failed (non-fatal):", draftError.message);
    }

    return json(req, {
      payment_id: String(payment.id),
      confirmation_url: confirmationData,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[yookassa] create error", message);
    return json(req, { error: "internal_error" }, 500);
  }
});
