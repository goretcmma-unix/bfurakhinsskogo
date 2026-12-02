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

    // Lightweight update: set donor_name to selected SBP bank before user completes payment
    if (body?.action === "set_bank") {
      const paymentId = cleanString(body?.payment_id, 120);
      const bankName = cleanString(body?.bank_name, 80);
      if (!paymentId || !bankName) return json(req, { error: "invalid_payload" }, 400);
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!supabaseUrl || !serviceRoleKey) return json(req, { error: "server_misconfigured" }, 500);
      const supabase = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
      const donorName = `${bankName} (СБП)`.slice(0, 200);
      const { error } = await supabase.from("yookassa_payments").update({ donor_name: donorName }).eq("payment_id", paymentId).in("status", ["pending", "waiting_for_capture"]);
      if (error) {
        console.error("[yookassa] set_bank failed", error.message);
        return json(req, { error: "update_failed" }, 500);
      }
      return json(req, { ok: true });
    }


    const amount = Number(body?.amount);
    if (!Number.isFinite(amount) || amount < 10 || amount > 1_000_000) {
      return json(req, { error: "invalid_amount" }, 400);
    }

    const value = amount.toFixed(2);
    const donorName = cleanString(body?.donor_name, 80) || "Перевод через СБП";
    const comment = cleanString(body?.comment, 200);
    const auth = basicAuth();
    const idempotenceKey = crypto.randomUUID();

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
    });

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

    const { error: draftError } = await supabase.from("yookassa_payments").insert({
      id: idempotenceKey,
      payment_id: String(payment.id),
      status: payment.status ?? "pending",
      amount: Number(value),
      currency: "RUB",
      donor_name: donorName,
      comment,
      description: DESCRIPTION,
      confirmation_url: confirmationData,
      metadata: { donor_name: donorName, comment },
      raw: payment,
    });

    if (draftError) {
      console.error("[yookassa] draft insert failed", draftError.message);
      return json(req, { error: "draft_save_failed" }, 500);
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
