/**
 * Прокси оплаты на своём домене: https://pay.fond-urakhinskogo.ru
 *
 * Зачем: на части телефонов (Samsung, отдельные iPhone) домен
 * *.supabase.co не резолвится или блокируется фильтрами/Private DNS.
 * Запрос создания платежа уходил в пустоту, и оплата «висела».
 * Браузер ходит на поддомен фонда, а Worker пересылает запрос
 * в Supabase Edge Function. Сам домен фонда у всех открывается.
 *
 * Проксируется только создание платежа. Секреты тут не хранятся:
 * apikey приходит от клиента и проверяется на стороне Supabase.
 */

const SUPABASE_BASE = 'https://ybgxfewbhjvtgdklzihr.supabase.co';

const TARGETS = {
  '/create-yookassa-payment': SUPABASE_BASE + '/functions/v1/create-yookassa-payment',
};

const ALLOWED_ORIGINS = new Set([
  'https://fond-urakhinskogo.ru',
  'https://www.fond-urakhinskogo.ru',
  'http://localhost:3011',
  'http://127.0.0.1:3011',
]);

const FALLBACK_ORIGIN = 'https://fond-urakhinskogo.ru';
const ALLOW_HEADERS = 'authorization, x-client-info, apikey, content-type';

function jsonResponse(body, status, allowOrigin) {
  return new Response(body, {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...corsHeaders(allowOrigin) },
  });
}

// Статус платежа для опроса: через тот же домен, чтобы на телефонах
// с блокировкой supabase.co экран оплаты всё равно увидел «оплачено».
async function paymentStatus(request, url, allowOrigin) {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(allowOrigin) });
  }
  if (request.method !== 'GET') {
    return jsonResponse(JSON.stringify({ error: 'method_not_allowed' }), 405, allowOrigin);
  }
  const paymentId = (url.searchParams.get('payment_id') || '').trim();
  if (!/^[A-Za-z0-9_-]{6,80}$/.test(paymentId)) {
    return jsonResponse(JSON.stringify({ error: 'invalid_payment_id' }), 400, allowOrigin);
  }
  const headers = new Headers();
  for (const name of ['apikey', 'authorization']) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  let upstream;
  try {
    upstream = await fetch(
      SUPABASE_BASE + '/rest/v1/yookassa_payments?payment_id=eq.' + encodeURIComponent(paymentId) + '&select=paid',
      { headers },
    );
  } catch (error) {
    return jsonResponse(JSON.stringify({ error: 'upstream_unreachable' }), 502, allowOrigin);
  }
  const text = await upstream.text();
  return jsonResponse(text, upstream.status, allowOrigin);
}

function corsHeaders(origin) {
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Headers': ALLOW_HEADERS,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    'Vary': 'Origin',
  };
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    const path = url.pathname.replace(/\/+$/, '') || '/';
    const target = TARGETS[path];
    const requestOrigin = request.headers.get('Origin') || '';
    const allowOrigin = ALLOWED_ORIGINS.has(requestOrigin) ? requestOrigin : FALLBACK_ORIGIN;

    if (!target && path !== '/payment-status') {
      return new Response(JSON.stringify({ error: 'not_found' }), {
        status: 404,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(allowOrigin) },
      });
    }

    if (path === '/payment-status') return paymentStatus(request, url, allowOrigin);

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(allowOrigin) });
    }

    if (request.method !== 'POST') {
      return new Response(JSON.stringify({ error: 'method_not_allowed' }), {
        status: 405,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(allowOrigin) },
      });
    }

    const headers = new Headers();
    for (const name of ['content-type', 'apikey', 'authorization']) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }
    // Origin фиксируем на домене фонда: функцию это устраивает, а CORS
    // для браузера выставляем отдельно ниже.
    headers.set('Origin', FALLBACK_ORIGIN);
    headers.set('User-Agent', 'fond-payment-proxy');

    let upstream;
    try {
      upstream = await fetch(target, {
        method: 'POST',
        headers,
        body: await request.arrayBuffer(),
      });
    } catch (error) {
      return new Response(JSON.stringify({ error: 'upstream_unreachable' }), {
        status: 502,
        headers: { 'Content-Type': 'application/json', ...corsHeaders(allowOrigin) },
      });
    }

    // Тело забираем как текст: так Content-Length и Content-Encoding
    // гарантированно совпадают с тем, что получит браузер.
    const text = await upstream.text();
    return new Response(text, {
      status: upstream.status,
      headers: {
        'Content-Type': upstream.headers.get('Content-Type') || 'application/json',
        'Cache-Control': 'no-store',
        ...corsHeaders(allowOrigin),
      },
    });
  },
};
