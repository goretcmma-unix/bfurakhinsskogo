/**
 * Supabase Edge Function: webhook ЮKassa (payment.succeeded).
 *
 * Защита:
 * - Белый список IP ЮKassa (x-forwarded-for / cf-connecting-ip), иначе 403.
 * - Встречная проверка через API ЮKassa (GET /v3/payments/{id}) с Basic Auth.
 * - Идемпотентность: если в yookassa_payments уже paid === true и status === 'succeeded' — 200.
 * - Сначала запись платежа в yookassa_payments (источник публичных отчётов), затем 200.
 *   Запись в transactions и user_funds — необязательный best-effort шаг.
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const YOOKASSA_PAYMENTS_URL = "https://api.yookassa.ru/v3/payments";
const FUND_ID = Deno.env.get("CHARITY_FUND_ID") ?? "00000000-0000-0000-0000-000000000001";
const SBP_CATEGORY_ID = "00000000-0000-0000-0000-000000000090";

const ALLOWED_IPV4 = [
  { base: ipToInt("185.71.76.0"), mask: 27 },
  { base: ipToInt("185.71.77.0"), mask: 27 },
  { base: ipToInt("77.75.153.0"), mask: 25 },
  { base: ipToInt("77.75.156.11"), mask: 32 },
  { base: ipToInt("77.75.156.35"), mask: 32 },
  { base: ipToInt("77.75.154.128"), mask: 25 },
];

function ipToInt(ip: string): number {
  const parts = ip.split(".").map((x) => parseInt(x, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) return -1;
  return ((parts[0] << 24) >>> 0) + (parts[1] << 16) + (parts[2] << 8) + parts[3];
}

function ipv4InCidr(ip: string, base: number, maskBits: number): boolean {
  const ipInt = ipToInt(ip);
  if (ipInt < 0) return false;
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ipInt & mask) === (base & mask);
}

function isAllowedIp(raw: string): boolean {
  const ip = raw.trim();
  if (!ip) return false;
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(ip)) {
    return ALLOWED_IPV4.some((r) => ipv4InCidr(ip, r.base, r.mask));
  }
  const lower = ip.toLowerCase();
  if (lower.startsWith("2a02:5180:")) return true;
  if (lower === "2a02:5180::") return true;
  return false;
}

function extractClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for") || "";
  if (xff) {
    const first = xff.split(",")[0]?.trim() || "";
    if (first) return first;
  }
  const cf = req.headers.get("cf-connecting-ip") || "";
  if (cf.trim()) return cf.trim();
  return "";
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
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

function toMoscowWallClock(iso: string | undefined): string {
  const parsed = Date.parse(iso ?? "");
  const ms = (Number.isFinite(parsed) ? parsed : Date.now()) + 3 * 3_600_000;
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, "+00:00");
}

function normalizePaidAt(payment: Record<string, any> | null | undefined): string | null {
  const candidates = [payment?.captured_at, payment?.created_at, new Date().toISOString()];
  for (const value of candidates) {
    if (typeof value === "string" && value.trim()) {
      const parsed = Date.parse(value);
      if (Number.isFinite(parsed)) return new Date(parsed).toISOString();
    }
  }
  return null;
}


/**
 * Владелец/активный участник фонда нужен только для необязательной записи в
 * transactions (там user_id NOT NULL). Если строки в user_funds нет — это не
 * ошибка: публичные отчёты читают сам yookassa_payments.
 */
async function resolveFundUserId(
  supabase: ReturnType<typeof createClient>,
): Promise<string | null> {
  try {
    const { data: owner } = await supabase
      .from("user_funds")
      .select("user_id")
      .eq("fund_id", FUND_ID)
      .eq("role", "owner")
      .limit(1)
      .maybeSingle();
    if (owner?.user_id) return owner.user_id;

    const { data: member } = await supabase
      .from("user_funds")
      .select("user_id")
      .eq("fund_id", FUND_ID)
      .eq("is_active", true)
      .limit(1)
      .maybeSingle();
    return member?.user_id ?? null;
  } catch (error) {
    console.warn(
      "[yookassa] user_funds lookup failed:",
      error instanceof Error ? error.message : String(error),
    );
    return null;
  }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== "POST") {
    return json({ error: "method_not_allowed" }, 405);
  }

  const clientIp = extractClientIp(req);
  console.log("[yookassa] webhook received, clientIp:", clientIp || "(empty)");
  if (!clientIp || !isAllowedIp(clientIp)) {
    console.warn("[yookassa] webhook forbidden by IP", clientIp || "(empty)");
    return json({ error: "forbidden" }, 403);
  }

  let event: Record<string, any>;
  try {
    event = await req.json() as Record<string, any>;
  } catch {
    console.error("[yookassa] invalid_json");
    return json({ error: "invalid_json" }, 400);
  }

  if (event?.event !== "payment.succeeded") {
    console.log("[yookassa] ignored event:", event?.event ?? null);
    return json({ ok: true, ignored: "event", event: event?.event ?? null });
  }

  const paymentId = String(event?.object?.id ?? event?.payment?.id ?? "");
  console.log("[yookassa] got paymentId:", paymentId);
  if (!paymentId) {
    console.error("[yookassa] missing_payment_id");
    return json({ error: "missing_payment_id" }, 400);
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    console.error("[yookassa] Supabase service role is not configured");
    return json({ error: "server_misconfigured" }, 500);
  }
  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  // Читаем строку платежа один раз: она нужна и для идемпотентности, и для update.
  const { data: draft, error: draftErr } = await supabase
    .from("yookassa_payments")
    .select("*")
    .eq("payment_id", paymentId)
    .maybeSingle();
  if (draftErr) {
    console.error("[yookassa] draft select error:", draftErr.message);
  }
  console.log("[yookassa] draft from DB:", draft ? { id: draft.id, payment_id: draft.payment_id, paid: draft.paid, amount: draft.amount } : null);

  if (draft?.paid === true && draft?.status === "succeeded") {
    console.log("[yookassa] already paid, skip");
    return json({
      ok: true,
      already_paid: true,
      payment_id: paymentId,
      transaction_id: draft?.transaction_id ?? null,
    });
  }

  try {
    // Встречная верификация через API ЮKassa
    const verifyUrl = `${YOOKASSA_PAYMENTS_URL}/${encodeURIComponent(paymentId)}`;
    console.log("[yookassa] verifying via API:", verifyUrl);
    const verification = await fetch(verifyUrl, {
      headers: { Authorization: basicAuth() },
    });
    console.log("[yookassa] API verification status:", verification.status);
    if (!verification.ok) {
      const text = await verification.text().catch(() => "");
      console.error("[yookassa] verification failed", verification.status, text.slice(0, 500));
      return json({ error: "verification_failed" }, 502);
    }

    const payment = await verification.json() as Record<string, any>;
    console.log("[yookassa] API payment:", {
      id: payment?.id,
      status: payment?.status,
      paid: payment?.paid,
      amount_value: payment?.amount?.value,
      amount_currency: payment?.amount?.currency,
    });
    if (String(payment?.id ?? "") !== paymentId) {
      console.warn("[yookassa] payment_id_mismatch");
      return json({ ok: true, ignored: "payment_id_mismatch" });
    }
    if (payment?.test === true && Deno.env.get("ALLOW_TEST_PAYMENTS") !== "true") {
      console.log("[yookassa] test payment ignored");
      return json({ ok: true, ignored: "test_payment", payment_id: paymentId });
    }
    if (payment?.status !== "succeeded" || payment?.paid !== true) {
      console.log("[yookassa] not succeeded/paid, status:", payment?.status, "paid:", payment?.paid);
      return json({ ok: true, ignored: "status", status: payment?.status ?? null, paid: payment?.paid ?? null });
    }

    const rawDonor = cleanString(payment?.metadata?.donor_name, 200);
    const donorName = (rawDonor && rawDonor !== "Частное лицо") ? rawDonor : "Перевод через СБП";
    const comment = cleanString(payment?.metadata?.comment, 1000);
    const amount = Number(payment?.amount?.value ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      console.error("[yookassa] invalid amount in verified payment", paymentId, payment?.amount);
      return json({ error: "invalid_amount" }, 502);
    }
    const paidAt = normalizePaidAt(payment);
    const draftId = (typeof draft?.id === "string" && draft.id) ? draft.id : paymentId;
    const row = {
      id: draftId,
      payment_id: paymentId,
      status: "succeeded",
      paid: true,
      paid_at: paidAt,
      amount,
      currency: payment?.amount?.currency ?? draft?.currency ?? "RUB",
      donor_name: donorName,
      comment: comment || draft?.comment || "",
      description: draft?.description ?? "Благотворительное пожертвование на уставную деятельность",
      confirmation_url: draft?.confirmation_url ?? payment?.confirmation?.confirmation_url ?? null,
      payment_method: payment?.payment_method ?? null,
      metadata: payment?.metadata ?? draft?.metadata ?? {},
      raw: payment,
    };
    const opRes = await supabase.from("yookassa_payments").upsert(row, { onConflict: "payment_id" });
    if (opRes.error) {
      console.error("[yookassa] Supabase upsert error", opRes.error.message, opRes.error.details);
      return json({ error: "db_error", details: opRes.error.message }, 500);
    }
    const savedPaymentId = paymentId;
    let transactionId: string | null = draft?.transaction_id ?? null;
    try {
      const userId = await resolveFundUserId(supabase);
      if (userId) {
        const bankTransactionId = `yookassa:${paymentId}`;
        const description = comment || "Благотворительное пожертвование через СБП";
        const { data: inserted } = await supabase.from("transactions").upsert({
          fund_id: FUND_ID, user_id: userId,
          transaction_date: toMoscowWallClock(payment.created_at ?? payment.captured_at),
          type: "income", amount, currency: "RUB", description,
          category_id: SBP_CATEGORY_ID, sender_name: donorName, source_type: "donation",
          comment, bank_transaction_id: bankTransactionId, payment_method: "sbp",
          data_source: "yookassa", is_public: true,
        }, { onConflict: "fund_id,bank_transaction_id", ignoreDuplicates: true }).select("id").maybeSingle();
        transactionId = inserted?.id ?? transactionId;
        if (!transactionId) {
          const { data: existing } = await supabase.from("transactions").select("id").eq("bank_transaction_id", bankTransactionId).maybeSingle();
          transactionId = existing?.id ?? null;
        }
        if (transactionId) await supabase.from("yookassa_payments").update({ transaction_id: transactionId }).eq("payment_id", paymentId);
      }
    } catch (e) { console.warn("[yookassa] transaction sync non-fatal", e); }

    return json({ ok: true, payment_id: paymentId, transaction_id: transactionId });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[yookassa] webhook error", message);
    return json({ error: "internal_error" }, 500);
  }
});
