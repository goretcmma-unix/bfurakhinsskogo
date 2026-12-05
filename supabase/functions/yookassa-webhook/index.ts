/**
 * Supabase Edge Function: webhook ЮKassa (payment.succeeded).
 *
 * Защита:
 * - Белый список IP ЮKassa (x-forwarded-for / cf-connecting-ip), иначе 403.
 * - Встречная проверка через API ЮKassa (GET /v3/payments/{id}) с Basic Auth.
 * - Идемпотентность: если в yookassa_payments уже paid === true и status === 'succeeded' — 200.
 * - Сначала запись платежа в yookassa_payments (источник публичных отчётов), затем 200.
 *   Запись в transactions и user_funds — необязательный best-effort шаг.
 * - Имя банка отправителя берётся из payment_method.payer_bank_details.bank_id
 *   (справочник SBP_BANK_NAMES в этом же файле), поэтому выбор банка на сайте
 *   не обязателен. Имя отправителя сохраняется в верхнем регистре.
 */
import { createClient } from "npm:@supabase/supabase-js@2";

const YOOKASSA_PAYMENTS_URL = "https://api.yookassa.ru/v3/payments";
const FUND_ID = Deno.env.get("CHARITY_FUND_ID") ?? "00000000-0000-0000-0000-000000000001";
const SBP_CATEGORY_ID = "00000000-0000-0000-0000-000000000090";

const SBP_BANK_NAMES: Record<string, string> = {
  "100000000001": "Газпромбанк",
  "100000000003": "Банк Синара",
  "100000000004": "Т-Банк",
  "100000000005": "Банк ВТБ",
  "100000000006": "АК БАРС БАНК",
  "100000000007": "Райффайзен Банк",
  "100000000008": "АЛЬФА-БАНК",
  "100000000010": "Банк ПСБ",
  "100000000013": "Совкомбанк",
  "100000000014": "Банк Русский Стандарт",
  "100000000017": "МТС-Банк",
  "100000000018": "ОТП Банк (OTP Bank)",
  "100000000020": "РСХБ",
  "100000000022": "НКО ЮМани",
  "100000000025": "МОСКОВСКИЙ КРЕДИТНЫЙ БАНК",
  "100000000026": "БАНК УРАЛСИБ",
  "100000000027": "Кредит Европа Банк (Россия)",
  "100000000028": "АКБ АВАНГАРД",
  "100000000029": "Банк Санкт-Петербург (БСПБ)",
  "100000000030": "ЮниКредит Банк",
  "100000000031": "КБ УБРиР",
  "100000000032": "Ренессанс Банк (Ренессанс Кредит)",
  "100000000034": "ТКБ БАНК",
  "100000000037": "ГЕНБАНК",
  "100000000040": "Банк ФИНАМ",
  "100000000041": "БКС Банк",
  "100000000042": "КБ ЮНИСТРИМ",
  "100000000043": "Газэнергобанк",
  "100000000044": "Экспобанк",
  "100000000045": "Банк ЗЕНИТ",
  "100000000046": "Металлинвестбанк",
  "100000000047": "АКБ Абсолют Банк",
  "100000000049": "Банк ВБРР",
  "100000000050": "КБ Кубань Кредит",
  "100000000051": "Банк ДАЛЕНА",
  "100000000052": "Банк Левобережный",
  "100000000053": "Бланк банк",
  "100000000055": "Банк Йошкар-Ола",
  "100000000056": "КБ Хлынов",
  "100000000058": "ВЛАДБИЗНЕСБАНК",
  "100000000059": "КБ Центр-инвест",
  "100000000062": "НОКССБАНК",
  "100000000064": "Кредит Урал Банк",
  "100000000067": "КБ Новый век",
  "100000000069": "СДМ-Банк",
  "100000000070": "Датабанк",
  "100000000071": "НС Банк",
  "100000000078": "Инго Банк",
  "100000000080": "АКБ Алмазэргиэнбанк",
  "100000000081": "АКБ Форштадт",
  "100000000082": "Банк ДОМ.РФ",
  "100000000084": "РосДорБанк",
  "100000000086": "ПНКО ЭЛПЛАТ",
  "100000000087": "Банк ПСКБ",
  "100000000088": "СКБ Приморья Примсоцбанк",
  "100000000090": "Контур.Банк",
  "100000000091": "БАНК СНГБ",
  "100000000092": "БыстроБанк",
  "100000000093": "Углеметбанк",
  "100000000094": "ЧЕЛЯБИНВЕСТБАНК",
  "100000000095": "АБ РОССИЯ",
  "100000000096": "Уралфинанс",
  "100000000098": "КБ РостФинанс",
  "100000000099": "КБ Модульбанк",
  "100000000102": "Банк Агророс",
  "100000000103": "КБ Пойдём!",
  "100000000105": "Эс-Би-Ай Банк",
  "100000000106": "ЧЕЛИНДБАНК",
  "100000000107": "АКИБАНК",
  "100000000108": "Азиатско-Тихоокеанский Банк",
  "100000000110": "КБ Москоммерцбанк",
  "100000000111": "Сбербанк",
  "100000000113": "АКБ Алеф-Банк",
  "100000000115": "НИКО-БАНК",
  "100000000117": "ПроБанк",
  "100000000118": "КБ АГРОПРОМКРЕДИТ",
  "100000000121": "КБ Солидарность",
  "100000000122": "ИК Банк",
  "100000000124": "БАНК ОРЕНБУРГ",
  "100000000126": "Банк Саратов",
  "100000000127": "Хакасский муниципальный банк",
  "100000000129": "КБ АРЕСБАНК",
  "100000000133": "ББР Банк",
  "100000000134": "НБД-Банк",
  "100000000135": "Банк Акцепт",
  "100000000136": "МЕТКОМБАНК",
  "100000000137": "Первый Дортрансбанк",
  "100000000138": "Тойота Банк",
  "100000000139": "КБ ЭНЕРГОТРАНСБАНК",
  "100000000140": "МБ Банк",
  "100000000142": "УРАЛПРОМБАНК",
  "100000000143": "Банк 131",
  "100000000144": "Тимер Банк",
  "100000000146": "КОШЕЛЕВ-БАНК",
  "100000000148": "КБ СИНКО-БАНК",
  "100000000149": "ГУТА-БАНК",
  "100000000150": "Яндекс",
  "100000000151": "Урал ФД",
  "100000000152": "Тольяттихимбанк",
  "100000000153": "Банк Венец",
  "100000000154": "Банк Аверс",
  "100000000158": "Банк ИТУРУП",
  "100000000159": "АКБ Энергобанк",
  "100000000160": "ЮГ-Инвестбанк",
  "100000000161": "КБ ЛОКО-Банк",
  "100000000163": "Снежинский",
  "100000000165": "Русьуниверсалбанк",
  "100000000166": "СИБСОЦБАНК",
  "100000000167": "АКБ МОСНАРБАНК",
  "100000000169": "МП Банк",
  "100000000170": "Банк Интеза",
  "100000000171": "МОРСКОЙ БАНК",
  "100000000172": "Банк Развитие-Столица",
  "100000000174": "Первый Инвестиционный Банк",
  "100000000175": "АКБ ТЕНДЕР-БАНК",
  "100000000176": "МОСКОМБАНК",
  "100000000177": "Банк НОВИКОМ (НОВИКОМБАНК)",
  "100000000180": "Кубаньторгбанк",
  "100000000181": "Автоторгбанк",
  "100000000182": "Банк Объединенный капитал",
  "100000000183": "Газтрансбанк",
  "100000000184": "АКБ НРБанк",
  "100000000185": "Нацинвестпромбанк",
  "100000000187": "Банк РЕСО Кредит",
  "100000000189": "ТАТСОЦБАНК",
  "100000000191": "КБЭР Банк Казани",
  "100000000192": "Банк МБА-МОСКВА",
  "100000000193": "КБ СТРОЙЛЕСБАНК",
  "100000000194": "КБ РУСНАРБАНК",
  "100000000195": "Кузнецкбизнесбанк",
  "100000000196": "Инбанк",
  "100000000197": "АКБ Трансстройбанк",
  "100000000198": "Экономбанк",
  "100000000199": "ИШБАНК",
  "100000000200": "АКБ СЛАВИЯ",
  "100000000201": "Банк Кремлевский",
  "100000000202": "Норвик Банк",
  "100000000203": "АКБ МЕЖДУНАРОДНЫЙ ФИНАНСОВЫЙ КЛУБ",
  "100000000205": "Банк Заречье",
  "100000000206": "Томскпромстройбанк",
  "100000000208": "Северный Народный Банк",
  "100000000211": "Банк АЛЕКСАНДРОВСКИЙ",
  "100000000212": "КБ Крокус-Банк",
  "100000000216": "Банк Финсервис",
  "100000000217": "АКБ ФОРА-БАНК",
  "100000000219": "Севергазбанк",
  "100000000222": "УКБ Новобанк",
  "100000000223": "СОЦИУМ-БАНК",
  "100000000225": "УКБ Белгородсоцбанк",
  "100000000226": "АКБ Приморье",
  "100000000228": "Прио-Внешторгбанк",
  "100000000229": "МС Банк Рус",
  "100000000230": "АКБ Солид",
  "100000000231": "ЦентроКредит",
  "100000000232": "РЕАЛИСТ БАНК",
  "100000000233": "НК Банк",
  "100000000234": "БАНК МОСКВА-СИТИ",
  "100000000235": "АКБ Держава",
  "100000000236": "Банк ИПБ",
  "100000000243": "Банк Национальный стандарт",
  "100000000245": "АКБ Ланта-Банк",
  "100000000247": "банк Раунд",
  "100000000248": "КБ ВНЕШФИНБАНК",
  "100000000254": "Банк Кузнецкий",
  "100000000258": "АИКБ Енисейский объединенный банк",
  "100000000259": "ВБ Банк (Вайлдберриз банк)",
  "100000000260": "Банк БЖФ",
  "100000000263": "Роял Кредит Банк",
  "100000000265": "Цифра банк",
  "100000000266": "банк Элита",
  "100000000267": "Банк Ставр",
  "100000000269": "Банк ЧБРР",
  "100000000270": "КБ Долинск",
  "100000000271": "НКО Мобильная карта",
  "100000000272": "Хайс Банк",
  "100000000273": "Озон Банк (Ozon)",
  "100000000278": "ФИНСТАР БАНК",
  "100000000282": "ЦМРБанк",
  "100000000284": "Банк Точка",
  "100000000285": "Промсельхозбанк (PayinRussia/Плати в России)",
  "100000000288": "Банк Пэйджин",
  "100000000289": "МТС Деньги (ЭКСИ Банк)",
  "100000000293": "ИКБР ЯРИНТЕРБАНК",
  "100000000294": "ПЕРВОУРАЛЬСКБАНК",
  "100000000295": "ЖИВАГО БАНК",
  "100000000296": "Плайт",
  "100000000298": "Банк РСИ",
  "100000000299": "МБ РУС Банк",
  "100000000301": "РОКЕТБАНК",
  "100000000306": "БАЛАКОВО-БАНК",
  "100000000307": "Банк Глобус",
  "100000000313": "НООСФЕРА",
  "100000000314": "БАНК МСКБ",
  "100000000315": "Qplus (ЕВРОАЛЬЯНС Банк)",
  "110000000005": "Банк ВТБ",
  "110000000288": "Авито Кошелек (Банк Пэйджин)",
  "120000000288": "Т2 card (Банк Пэйджин)",
};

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

const GENERIC_DONOR_NAMES = new Set(["ПЕРЕВОД ЧЕРЕЗ СБП", "ЧАСТНОЕ ЛИЦО"]);

/** Имя отправителя в отчёте всегда хранится в верхнем регистре. */
function toSenderCase(value: string): string {
  return value.trim().toLocaleUpperCase("ru-RU");
}

function isGenericDonor(name: string): boolean {
  const normalized = toSenderCase(name);
  return !normalized || GENERIC_DONOR_NAMES.has(normalized);
}

/**
 * Банк плательщика из данных СБП ЮKassa.
 * payer_bank_details.bank_id — идентификатор НСПК (например, 100000000004 = Т-Банк),
 * он есть в API-ответе даже если на сайте банк не выбирали.
 */
function resolvePayerBankName(payment: Record<string, any> | null | undefined): string {
  const rawId = String(payment?.payment_method?.payer_bank_details?.bank_id ?? "").trim();
  const bankId = rawId.replace(/^bank/i, "");
  if (!bankId) return "";
  return SBP_BANK_NAMES[bankId] ?? "";
}

/**
 * Имя отправителя для отчёта (в верхнем регистре):
 * 1) явно выбранный банк (если черновик сохранился);
 * 2) банк плательщика из payer_bank_details.bank_id;
 * 3) donor_name из metadata;
 * 4) «Перевод через СБП».
 */
function resolveDonorName(
  payment: Record<string, any> | null | undefined,
  draftDonor?: unknown,
): string {
  const fromDraft = cleanString(draftDonor, 200);
  if (!isGenericDonor(fromDraft)) return toSenderCase(fromDraft);

  const bankName = resolvePayerBankName(payment);
  if (bankName) return toSenderCase(bankName);

  const fromMetadata = cleanString(payment?.metadata?.donor_name, 200);
  if (!isGenericDonor(fromMetadata)) return toSenderCase(fromMetadata);

  return "ПЕРЕВОД ЧЕРЕЗ СБП";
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

/**
 * Идемпотентно гарантирует наличие строки в transactions для платежа.
 * Возвращает id существующей/созданной строки либо null, если создать не удалось
 * (это не критично: публичные отчёты читают yookassa_payments).
 */
async function ensurePaymentTransaction(
  supabase: ReturnType<typeof createClient>,
  params: {
    paymentId: string;
    userId: string | null;
    amount: number;
    donorName: string;
    comment: string;
    transactionDate: string;
  },
): Promise<string | null> {
  const { paymentId, userId, amount, donorName, comment, transactionDate } = params;
  if (!Number.isFinite(amount) || amount <= 0) return null;

  const bankTransactionId = `yookassa:${paymentId}`;
  const { data: existing } = await supabase
    .from("transactions")
    .select("id")
    .eq("fund_id", FUND_ID)
    .eq("bank_transaction_id", bankTransactionId)
    .maybeSingle();
  if (existing?.id) return existing.id;

  const description = comment || "Благотворительное пожертвование через СБП";
  const { data: inserted, error } = await supabase
    .from("transactions")
    .insert({
      fund_id: FUND_ID,
      user_id: userId,
      transaction_date: transactionDate,
      type: "income",
      amount,
      currency: "RUB",
      description,
      category_id: SBP_CATEGORY_ID,
      sender_name: donorName,
      source_type: "donation",
      comment,
      bank_transaction_id: bankTransactionId,
      payment_method: "sbp",
      data_source: "yookassa",
      is_public: true,
    })
    .select("id")
    .maybeSingle();

  if (error) {
    console.warn("[yookassa] transaction insert failed (non-fatal):", error.message);
    // Параллельный webhook мог успеть вставить строку раньше — перечитываем.
    const { data: again } = await supabase
      .from("transactions")
      .select("id")
      .eq("fund_id", FUND_ID)
      .eq("bank_transaction_id", bankTransactionId)
      .maybeSingle();
    return again?.id ?? null;
  }
  return inserted?.id ?? null;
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
    // Платёж уже записан, но строка в transactions могла не создаться или
    // имя банка могло остаться заглушкой/в нижнем регистре при предыдущей
    // попытке. Повторный вебхук чинит это.
    const storedDonor = cleanString(draft?.donor_name, 200);
    let donorName = toSenderCase(storedDonor) || "ПЕРЕВОД ЧЕРЕЗ СБП";
    let transactionId: string | null = draft?.transaction_id ?? null;
    if (isGenericDonor(storedDonor)) {
      try {
        const bankRes = await fetch(
          `${YOOKASSA_PAYMENTS_URL}/${encodeURIComponent(paymentId)}`,
          { headers: { Authorization: basicAuth() } },
        );
        if (bankRes.ok) {
          const payment = await bankRes.json() as Record<string, any>;
          donorName = resolveDonorName(payment);
        } else {
          await bankRes.body?.cancel();
        }
      } catch (e) {
        console.warn("[yookassa] already_paid bank resolve non-fatal", e);
      }
    }
    if (donorName !== storedDonor) {
      try {
        await supabase.from("yookassa_payments").update({ donor_name: donorName }).eq("payment_id", paymentId);
        await supabase
          .from("transactions")
          .update({ sender_name: donorName })
          .eq("fund_id", FUND_ID)
          .eq("bank_transaction_id", `yookassa:${paymentId}`);
      } catch (e) {
        console.warn("[yookassa] already_paid donor update non-fatal", e);
      }
    }
    if (!transactionId) {
      try {
        const userId = await resolveFundUserId(supabase);
        transactionId = await ensurePaymentTransaction(supabase, {
          paymentId,
          userId,
          amount: Number(draft?.amount ?? 0),
          donorName,
          comment: cleanString(draft?.comment, 1000),
          transactionDate: toMoscowWallClock(draft?.paid_at ?? draft?.created_at),
        });
        if (transactionId) {
          await supabase.from("yookassa_payments").update({ transaction_id: transactionId }).eq("payment_id", paymentId);
        }
      } catch (e) {
        console.warn("[yookassa] already_paid transaction sync non-fatal", e);
      }
    }
    console.log("[yookassa] already paid, skip");
    return json({
      ok: true,
      already_paid: true,
      payment_id: paymentId,
      transaction_id: transactionId,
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

    const donorName = resolveDonorName(payment, draft?.donor_name);
    const comment = cleanString(payment?.metadata?.comment, 1000);
    const amount = Number(payment?.amount?.value ?? 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      console.error("[yookassa] invalid amount in verified payment", paymentId, payment?.amount);
      return json({ error: "invalid_amount" }, 502);
    }
    const paidAt = normalizePaidAt(payment);
    const row: Record<string, any> = {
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
      metadata: payment?.metadata ?? draft?.metadata ?? {},
      raw: payment,
    };
    // Если черновик уже был — сохраняем его id; иначе id сгенерирует БД.
    if (typeof draft?.id === "string" && draft.id) row.id = draft.id;
    const opRes = await supabase.from("yookassa_payments").upsert(row, { onConflict: "payment_id" });
    if (opRes.error) {
      console.error("[yookassa] Supabase upsert error", opRes.error.message, opRes.error.details);
      return json({ error: "db_error", details: opRes.error.message }, 500);
    }
    let transactionId: string | null = draft?.transaction_id ?? null;
    try {
      // user_id может быть null (в текущей БД допускается) — не блокируем запись,
      // если в user_funds нет владельца/участника фонда.
      const userId = await resolveFundUserId(supabase);
      transactionId = transactionId ?? await ensurePaymentTransaction(supabase, {
        paymentId,
        userId,
        amount,
        donorName,
        comment,
        transactionDate: toMoscowWallClock(payment.created_at ?? payment.captured_at),
      });
      if (transactionId) {
        await supabase.from("yookassa_payments").update({ transaction_id: transactionId }).eq("payment_id", paymentId);
        // Держим имя отправителя в transactions в актуальном состоянии
        // (например, если строка была создана до определения банка).
        await supabase.from("transactions").update({ sender_name: donorName }).eq("id", transactionId);
      }
    } catch (e) {
      console.warn("[yookassa] transaction sync non-fatal", e);
    }

    return json({ ok: true, payment_id: paymentId, transaction_id: transactionId });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error("[yookassa] webhook error", message);
    return json({ error: "internal_error" }, 500);
  }
});
