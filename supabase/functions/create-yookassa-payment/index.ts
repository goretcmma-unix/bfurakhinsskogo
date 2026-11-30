/**
 * Supabase Edge Function: создание платежа ЮKassa v3 через СБП.
 *
 * Секреты (Supabase → Project Settings → Edge Functions → Secrets):
 *   YOOKASSA_SHOP_ID
 *   YOOKASSA_SECRET_KEY
 *   SITE_URL            — домен сайта, куда ЮKassa возвращает плательщика
 *   YOOKASSA_PAYMENT_METHOD — 'sbp' (по умолчанию) или 'bank_card' для тестового
 *                            магазина, где СБП недоступна
 *
 * Чеки 54-ФЗ НЕ создаём: блок `receipt` намеренно отсутствует.
 */

import { createClient } from 'npm:@supabase/supabase-js@2'

const YOOKASSA_PAYMENTS_URL = 'https://api.yookassa.ru/v3/payments'
const DEFAULT_SITE_URL = 'https://fond-urakhinskogo.ru'
const DESCRIPTION = 'Благотворительное пожертвование на уставную деятельность'
const FUND_ID = Deno.env.get('CHARITY_FUND_ID') ?? '00000000-0000-0000-0000-000000000001'

const corsHeaders: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS'
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' }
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

/** В тестовом магазине ЮKassa доступны только карты и ЮMoney, не СБП. */
function paymentMethod(): 'sbp' | 'bank_card' {
  const configured = (Deno.env.get('YOOKASSA_PAYMENT_METHOD') || 'sbp').trim().toLowerCase()
  return configured === 'bank_card' ? 'bank_card' : 'sbp'
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })

  if (req.method !== 'POST') {
    return json({ error: 'method_not_allowed' }, 405)
  }

  try {
    let body: Record<string, unknown>
    try {
      body = await req.json() as Record<string, unknown>
    } catch {
      return json({ error: 'invalid_json' }, 400)
    }

    const amount = Number(body?.amount)
    if (!Number.isFinite(amount) || amount < 10 || amount > 1_000_000) {
      return json({ error: 'invalid_amount' }, 400)
    }

    const value = amount.toFixed(2)
    const donorName = cleanString(body?.donor_name, 200) || 'Частное лицо'
    const comment = cleanString(body?.comment, 1000)
    const siteUrl = (Deno.env.get('SITE_URL') || DEFAULT_SITE_URL).trim().replace(/\/+$/, '')
    const auth = basicAuth()
    // Idempotence-Key одновременно служит локальным id черновика.
    const idempotenceKey = crypto.randomUUID()

    const providerResponse = await fetch(YOOKASSA_PAYMENTS_URL, {
      method: 'POST',
      headers: {
        Authorization: auth,
        'Idempotence-Key': idempotenceKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        amount: { value, currency: 'RUB' },
        capture: true,
        payment_method_data: { type: paymentMethod() },
        confirmation: { type: 'redirect', return_url: siteUrl },
        description: DESCRIPTION,
        metadata: { donor_name: donorName, comment }
      })
    })

    if (!providerResponse.ok) {
      const text = await providerResponse.text().catch(() => '')
      console.error('[yookassa] create failed', providerResponse.status, text.slice(0, 500))
      return json({ error: 'payment_provider_error' }, 502)
    }

    const payment = await providerResponse.json() as Record<string, any>
    const confirmationUrl = payment?.confirmation?.confirmation_url
    if (!payment?.id || !confirmationUrl) {
      console.error('[yookassa] unexpected payment payload', JSON.stringify(payment).slice(0, 500))
      return json({ error: 'invalid_payment_response' }, 502)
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

    const { error: draftError } = await supabase.from('yookassa_payments').insert({
      id: idempotenceKey,
      payment_id: String(payment.id),
      status: payment.status ?? 'pending',
      amount: Number(value),
      currency: 'RUB',
      donor_name: donorName,
      comment,
      description: DESCRIPTION,
      confirmation_url: confirmationUrl,
      metadata: { donor_name: donorName, comment },
      raw: payment
    })

    if (draftError) {
      console.error('[yookassa] draft insert failed', draftError.message)
      return json({ error: 'draft_save_failed' }, 500)
    }

    return json({
      payment_id: String(payment.id),
      confirmation_url: confirmationUrl
    })
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error('[yookassa] create error', message)
    return json({ error: 'internal_error' }, 500)
  }
})
