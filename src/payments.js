// زیرساخت پرداخت شهریهٔ کلاس
// provider پیش‌فرض «sandbox» است: صفحهٔ پرداخت خود اپ، بدون کسر وجه — برای تست و دمو.
// برای وصل شدن به درگاه بانکی واقعی: PAYMENT_GATEWAY=zarinpal و ZARINPAL_MERCHANT_ID=... را تنظیم کنید.
// مبلغ‌ها در کل پروژه «تومان» هستند و فقط موقع ارسال به زرین‌پال به ریال تبدیل می‌شوند.

export const PAYMENT_GATEWAY_SANDBOX = 'sandbox';
export const PAYMENT_GATEWAY_ZARINPAL = 'zarinpal';

export function paymentConfig(env = {}) {
  const requested = String((env && env.PAYMENT_GATEWAY) || '').trim().toLowerCase();
  const provider = requested === PAYMENT_GATEWAY_ZARINPAL ? PAYMENT_GATEWAY_ZARINPAL : PAYMENT_GATEWAY_SANDBOX;
  return {
    provider,
    merchantId: String((env && env.ZARINPAL_MERCHANT_ID) || '').trim(),
    testMode: provider === PAYMENT_GATEWAY_SANDBOX,
  };
}

export function toRial(toman) {
  return Math.max(0, Math.round(Number(toman) || 0)) * 10;
}

async function postJson(url, payload) {
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  return data && typeof data === 'object' ? data : {};
}

// ساخت تراکنش؛ خروجی: { authority, gatewayUrl }
export async function startGatewayPayment({ config, amountToman, description, callbackUrl, mobile, origin }) {
  if (config.provider === PAYMENT_GATEWAY_ZARINPAL) {
    if (!config.merchantId) {
      throw new Error('درگاه بانکی پیکربندی نشده است؛ برای زرین‌پال مقدار ZARINPAL_MERCHANT_ID لازم است');
    }
    const data = await postJson('https://payment.zarinpal.com/pg/v4/payment/request.json', {
      merchant_id: config.merchantId,
      amount: toRial(amountToman),
      description,
      callback_url: callbackUrl,
      metadata: mobile ? { mobile } : {},
    });
    const authority = data?.data?.authority;
    if (!authority || Number(data?.data?.code) !== 100) {
      throw new Error(data?.errors?.message || 'ساخت تراکنش در درگاه بانکی ناموفق بود');
    }
    return { authority, gatewayUrl: `https://payment.zarinpal.com/pg/StartPay/${authority}` };
  }

  // درگاه آزمایشی: صفحهٔ پرداخت همین اپ؛ هیچ پولی جابه‌جا نمی‌شود
  const authority = String(crypto.randomUUID()).replace(/-/g, '');
  return { authority, gatewayUrl: `${origin}/api/payments/gateway/${authority}` };
}

// تأیید تراکنش بعد از بازگشت از درگاه؛ خروجی: { ok, refId, message }
export async function verifyGatewayPayment({ config, authority, amountToman }) {
  if (config.provider === PAYMENT_GATEWAY_ZARINPAL) {
    if (!config.merchantId) return { ok: false, refId: '', message: 'درگاه بانکی پیکربندی نشده است' };
    const data = await postJson('https://payment.zarinpal.com/pg/v4/payment/verify.json', {
      merchant_id: config.merchantId,
      amount: toRial(amountToman),
      authority,
    });
    const code = Number(data?.data?.code);
    if (code === 100 || code === 101) {
      return { ok: true, refId: String(data?.data?.ref_id || ''), message: '' };
    }
    return { ok: false, refId: '', message: data?.errors?.message || 'پرداخت تأیید نشد' };
  }
  return { ok: true, refId: 'SANDBOX-' + String(authority).slice(0, 8).toUpperCase(), message: '' };
}
