/**
 * Supabase Edge Function: webhook ЮKassa (payment.succeeded).
 *
 * Уведомление не доверяем: всегда перепроверяем платёж через GET /v3/payments/{id}
 * и только при status === 'succeeded' && paid === true записываем его в БД.
 * Повторные webhook-и безопасны: уникальный bank_transaction_id = yookassa:<id>.
 * Платежи тестового магазина (test: true) по умолчанию НЕ попадают в отчёт.
 *
 * Секреты: YOOKASSA_SHOP_ID, YOOKASSA_SECRET_KEY.
 * ALLOW_TEST_PAYMENTS=true — временно разрешить тестовые платежи в отчёте.
 * Для этой функции в Supabase нужно выключить JWT verification (verify_jwt = false).
 */

import { createClient } from 'npm:@supabase/supabase-js@2'

const YOOKASSA_PAYMENTS_URL = 'https://api.yookassa.ru/v3/payments'
const FUND_ID = Deno.env.get('CHARITY_FUND_ID') ?? '00000000-0000-0000-0000-000000000001'
// Категория «СБП» создаётся миграцией supabase/migrations/*_yookassa_sbp.sql
const SBP_CATEGORY_ID = '00000000-0000-0000-0000-000000000090'

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' }
  })
}

function basicAuth(): string {
  const shopId = Deno.env.get('YOOKASSA_SHOP_ID')
  const secretKey = Deno.env.get('YOOKASSA_SECRET_KEY')
  if (!shopId || !secretKey) {
    throw new Error('YOOKASSA_SHOP_ID / YOOKASSA_SECRET_KEY are not configured')
  }
  return `Basic ${btoa(`${shopId}:${secretKey}`)}`
}

function cleanString(value: unknown, maxLength: number): string {
  return String(value ?? '')
    .replace(/[\u0000-\u001F\u007F]/g, ' ')
    .trim()
    .slice(0, maxLength)
}

/**
 * В этом проекте выписка хранит «местное» время как +00:00 (см. Sber sync), поэтому
 * public_transactions показывает те же часы, что видит плательщик в МСК.
 */
function toMoscowWallClock(iso: string | undefined): string {
  const parsed = Date.parse(iso ?? '')
  const ms = (Number.isFinite(parsed) ? parsed : Date.now()) + 3 * 3_600_000
  return new Date(ms).toISOString().replace(/\.\d{3}Z$/, '+00:00')
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405)
  }

  let event: Record<string, any>
  try {
    event = await req.json() as Record<string, any>
  } catch {
    return json({ error: 'invalid_json' }, 400)
  }

  if (event?.event !== 'payment.succeeded') {
    return json({ ok: true, ignored: 'event', event: event?.event ?? null })
  }

  const paymentId = String(event?.object?.id ?? event?.payment?.id ?? '')
  if (!paymentId) {
    return json({ error: 'missing_payment_id' }, 400)
  }

  try {
    const verification = await fetch(`${YOOKASSA_PAYMENTS_URL}/${encodeURIComponent(paymentId)}`, {
      headers: { Authorization: basicAuth() }
    })
    if (!verification.ok) {
      const text = await verification.text().catch(() => '')
      console.error('[yookassa] verification failed', verification.status, text.slice(0, 500))
      return json({ error: 'verification_failed' }, 502)
    }

    const payment = await verification.json() as Record<string, any>
    if (String(payment?.id ?? '') !== paymentId) {
      return json({ ok: true, ignored: 'payment_id_mismatch' })
    }
    if (payment?.test === true && Deno.env.get('ALLOW_TEST_PAYMENTS') !== 'true') {
      return json({ ok: true, ignored: 'test_payment', payment_id: paymentId })
    }
    if (payment?.status !== 'succeeded' || payment?.paid !== true) {
      return json({ ok: true, ignored: 'status', status: payment?.status ?? null, paid: payment?.paid ?? null })
    }

    const supabaseUrl = Deno.env.get('SUPABASE_URL')
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')
    if (!supabaseUrl || !serviceRoleKey) {
      console.error('[yookassa] Supabase service role is not configured')
      return json({ error: 'server_misconfigured' }, 500)
    }
    const supabase = createClient(supabaseUrl, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false }
    })

    const { data: draft } = await supabase
      .from('yookassa_payments')
      .select('*')
      .eq('payment_id', paymentId)
      .maybeSingle()

    const donorName = cleanString(
      draft?.donor_name ?? payment?.metadata?.donor_name,
      200
    ) || 'Частное лицо'
    const comment = cleanString(draft?.comment ?? payment?.metadata?.comment, 1000)
    const amount = Number(payment?.amount?.value ?? draft?.amount ?? 0)
    if (!Number.isFinite(amount) || amount <= 0) {
      console.error('[yookassa] invalid amount in verified payment', paymentId, payment?.amount)
      return json({ error: 'invalid_amount' }, 502)
    }

    const { data: owner } = await supabase
      .from('user_funds')
      .select('user_id')
      .eq('fund_id', FUND_ID)
      .eq('role', 'owner')
      .limit(1)
      .maybeSingle()
    const { data: anyMember } = owner
      ? { data: null }
      : await supabase
          .from('user_funds')
          .select('user_id')
          .eq('fund_id', FUND_ID)
          .eq('is_active', true)
          .limit(1)
          .maybeSingle()
    const userId = owner?.user_id ?? anyMember?.user_id
    if (!userId) {
      console.error('[yookassa] no user_funds row for fund', FUND_ID)
      return json({ error: 'fund_user_missing' }, 500)
    }

    const bankTransactionId = `yookassa:${payment.id}`
    const description = comment || 'Благотворительное пожертвование через СБП'

    const { data: inserted } = await supabase
      .from('transactions')
      .upsert({
        fund_id: FUND_ID,
        user_id: userId,
        transaction_date: toMoscowWallClock(payment.created_at ?? payment.captured_at),
        type: 'income',
        amount,
        currency: 'RUB',
        description,
        category_id: SBP_CATEGORY_ID,
        sender_name: donorName,
        source_type: 'donation',
        comment,
        bank_transaction_id: bankTransactionId,
        payment_method: 'sbp',
        data_source: 'yookassa',
        is_public: true
      }, { onConflict: 'fund_id,bank_transaction_id', ignoreDuplicates: true })
      .select('id')
      .maybeSingle()

    let transactionId = inserted?.id ?? null
    if (!transactionId) {
      // upsert с ignoreDuplicates ничего не вернул — платёж уже был записан ранее.
      const { data: existing } = await supabase
        .from('transactions')
        .select('id')
        .eq('bank_transaction_id', bankTransactionId)
        .maybeSingle()
      transactionId = existing?.id ?? null
    }

    const paidAt = payment.captured_at ?? payment.succeeded_at ?? new Date().toISOString()
    const draftUpdate = {
      payment_id: paymentId,
      status: payment.status,
      paid: payment.paid,
      paid_at: paidAt,
      transaction_id: transactionId,
      raw: payment
    }

    if (draft) {
      await supabase.from('yookassa_payments').update(draftUpdate).eq('payment_id', paymentId)
    } else {
      // Черновик мог не сохраниться при создании — восстанавливаем из webhook.
      await supabase.from('yookassa_payments').insert({
        id: crypto.randomUUID(),
        ...draftUpdate,
        amount,
        currency: 'RUB',
        donor_name: donorName,
        comment,
        description: 'Благотворительное пожертвование на уставную деятельность',
        confirmation_url: null
      })
    }

    return json({ ok: true, payment_id: paymentId, transaction_id: transactionId })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[yookassa] webhook error', message)
    return json({ error: 'internal_error' }, 500)
  }
})
