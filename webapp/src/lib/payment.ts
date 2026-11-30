import 'server-only';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { supabaseAdmin } from './supabase/server';
import { checkoutUrlMatchesMode } from './payment-mode';
import { isMatchingPaymentStatus } from './payment-status';

/**
 * F10 Langganan & pembayaran lewat Midtrans Snap (QRIS, e-wallet, VA).
 * Tanpa MIDTRANS_SERVER_KEY dipakai mode simulasi agar alur bisa diuji tanpa akun gateway.
 * Status langganan hanya diubah di server (secret key); RLS membuat pengguna tidak bisa mengubahnya sendiri.
 */
export const HARGA_PRO = 49000;
export const simulated = () => !process.env.MIDTRANS_SERVER_KEY;

export async function createCheckout(businessId: number, user: { nama: string; email: string }, origin: string) {
  const db = supabaseAdmin();
  const { data: sub, error: subError } = await db.from('subscriptions').select('id').eq('business_id', businessId).maybeSingle();
  if (subError || !sub) throw new Error('Langganan belum tersedia. Silakan muat ulang halaman.');

  const isSimulation = simulated();
  const isProduction = process.env.MIDTRANS_PRODUCTION === 'true';
  const mode = isSimulation ? 'simulation' : isProduction ? 'production' : 'sandbox';
  const base = isProduction ? 'https://app.midtrans.com' : 'https://app.sandbox.midtrans.com';
  const cutoff = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: pending } = await db.from('payments')
    .select('url_pembayaran')
    .eq('subscription_id', sub.id)
    .eq('status', 'menunggu')
    .gte('created_at', cutoff)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (pending?.url_pembayaran && checkoutUrlMatchesMode(pending.url_pembayaran, mode, origin)) {
    return pending.url_pembayaran;
  }

  const ref = `IU-${businessId}-${Date.now().toString(36)}-${randomBytes(2).toString('hex').toUpperCase()}`;
  const { error: insertError } = await db.from('payments')
    .insert({ subscription_id: sub.id, jumlah: HARGA_PRO, status: 'menunggu', ref_gateway: ref });
  if (insertError) throw new Error('Gagal membuat tagihan pembayaran. Silakan coba lagi.');

  if (isSimulation) {
    const url = `${origin}/langganan/simulasi/${ref}`;
    await db.from('payments').update({ url_pembayaran: url }).eq('ref_gateway', ref);
    return url;
  }

  const res = await fetch(`${base}/snap/v1/transactions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json',
      Authorization: 'Basic ' + Buffer.from(`${process.env.MIDTRANS_SERVER_KEY}:`).toString('base64') },
    body: JSON.stringify({
      transaction_details: { order_id: ref, gross_amount: HARGA_PRO },
      item_details: [{ id: 'PRO-1BLN', price: HARGA_PRO, quantity: 1, name: 'InsightUsaha Pro 1 bulan' }],
      customer_details: { first_name: user.nama, email: user.email },
      enabled_payments: ['other_qris', 'gopay', 'shopeepay', 'bca_va', 'bni_va', 'bri_va', 'permata_va', 'echannel'],
      callbacks: {
        finish: `${origin}/langganan?ref=${encodeURIComponent(ref)}`,
        error: `${origin}/langganan?ref=${encodeURIComponent(ref)}`,
        pending: `${origin}/langganan?ref=${encodeURIComponent(ref)}`,
      },
      custom_expiry: { order_time: new Date().toISOString(), expiry_duration: 1440, unit: 'minute' },
    }),
    signal: AbortSignal.timeout(30_000),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.redirect_url) {
    await db.from('payments').update({ status: 'gagal', payload: body }).eq('ref_gateway', ref);
    await db.from('error_logs').insert({ jenis: 'pembayaran', pesan: `Gagal membuat transaksi Midtrans: HTTP ${res.status}`, business_id: businessId });
    throw new Error('Gagal membuat tagihan pembayaran. Silakan coba lagi.');
  }
  await db.from('payments').update({ url_pembayaran: body.redirect_url }).eq('ref_gateway', ref);
  return body.redirect_url as string;
}

export function verifySignature(p: Record<string, unknown>) {
  if (!process.env.MIDTRANS_SERVER_KEY) return false;
  const expected = createHash('sha512')
    .update(`${p.order_id ?? ''}${p.status_code ?? ''}${p.gross_amount ?? ''}${process.env.MIDTRANS_SERVER_KEY ?? ''}`).digest('hex');
  const got = String(p.signature_key ?? '');
  return got.length === expected.length && timingSafeEqual(Buffer.from(got), Buffer.from(expected));
}

export function paymentStatus(p: Record<string, unknown>) {
  const status = String(p.transaction_status ?? '');
  const fraud = String(p.fraud_status ?? 'accept');
  if (['settlement', 'capture'].includes(status) && fraud === 'accept') return 'lunas';
  if (['deny', 'cancel', 'failure'].includes(status)) return 'gagal';
  if (status === 'expire') return 'kedaluwarsa';
  return 'menunggu';
}

/** Proses notifikasi pembayaran (webhook atau simulasi). Idempoten: notifikasi ulang tidak menambah masa aktif. */
export async function handleNotification(p: Record<string, unknown>) {
  const db = supabaseAdmin();
  const orderId = String(p.order_id ?? '');
  if (!orderId) return false;
  const { data: pay, error: paymentError } = await db.from('payments')
    .select('id, status, subscription_id, jumlah')
    .eq('ref_gateway', orderId)
    .maybeSingle();
  if (paymentError) throw new Error('Tidak dapat membaca tagihan pembayaran.');
  if (!pay) return false;
  if (p.gross_amount != null && Number(p.gross_amount) !== pay.jumlah) return false;
  const next = paymentStatus(p);
  const already = pay.status === 'lunas';

  const { data: changed, error: updateError } = await db.from('payments')
    .update({ status: already ? 'lunas' : next, metode: p.payment_type ?? null, payload: p, ...(next === 'lunas' && !already ? { dibayar_pada: new Date().toISOString() } : {}) })
    .eq('id', pay.id).neq('status', 'lunas').select('id');
  if (updateError) throw new Error('Tidak dapat memperbarui status pembayaran.');
  // Ubah status hanya bila belum lunas, sehingga dua notifikasi bersamaan tidak memperpanjang dua kali.
  if (next === 'lunas' && !already && changed?.length) await activatePro(pay.subscription_id);
  return true;
}

export type PaymentCheckStatus = 'lunas' | 'menunggu' | 'gagal' | 'kedaluwarsa' | 'tidak_ditemukan';

export async function syncPaymentStatus(ref: string, businessId: number): Promise<PaymentCheckStatus> {
  if (!/^IU-[a-zA-Z0-9-]{1,96}$/.test(ref)) return 'tidak_ditemukan';
  const db = supabaseAdmin();
  const { data: payment, error: paymentError } = await db.from('payments')
    .select('id, status, subscription_id, jumlah, subscriptions!inner(business_id)')
    .eq('ref_gateway', ref)
    .eq('subscriptions.business_id', businessId)
    .maybeSingle();
  if (paymentError) throw new Error('Tidak dapat membaca tagihan pembayaran.');
  if (!payment) return 'tidak_ditemukan';
  if (payment.status === 'lunas') return 'lunas';
  if (simulated()) return payment.status as PaymentCheckStatus;

  const key = process.env.MIDTRANS_SERVER_KEY;
  if (!key) throw new Error('Server Key Midtrans belum diatur.');
  const api = process.env.MIDTRANS_PRODUCTION === 'true'
    ? 'https://api.midtrans.com'
    : 'https://api.sandbox.midtrans.com';
  const response = await fetch(`${api}/v2/${encodeURIComponent(ref)}/status`, {
    headers: {
      Accept: 'application/json',
      Authorization: `Basic ${Buffer.from(`${key}:`).toString('base64')}`,
    },
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok) throw new Error(`Midtrans status check failed (${response.status}).`);
  if (!isMatchingPaymentStatus(payload, ref, payment.jumlah)) {
    throw new Error('Status Midtrans tidak cocok dengan tagihan ini.');
  }
  if (!await handleNotification(payload)) throw new Error('Tagihan tidak ditemukan saat memperbarui status.');

  const { data: updated, error: statusError } = await db.from('payments')
    .select('status')
    .eq('id', payment.id)
    .maybeSingle();
  if (statusError) throw new Error('Tidak dapat membaca status pembayaran terbaru.');
  if (!updated || !isPaymentCheckStatus(updated.status)) throw new Error('Status pembayaran tidak valid.');
  return updated.status;
}

function isPaymentCheckStatus(status: string): status is PaymentCheckStatus {
  return ['lunas', 'menunggu', 'gagal', 'kedaluwarsa', 'tidak_ditemukan'].includes(status);
}

export async function activatePro(subscriptionId: number) {
  const db = supabaseAdmin();
  const { data: s, error: readError } = await db.from('subscriptions').select('*').eq('id', subscriptionId).maybeSingle();
  if (readError) throw new Error('Tidak dapat membaca langganan untuk aktivasi Pro.');
  if (!s) throw new Error('Langganan untuk aktivasi Pro tidak ditemukan.');
  const stillPro = s.paket === 'pro' && s.status === 'aktif' && s.berakhir && new Date(s.berakhir) > new Date();
  const base = stillPro ? new Date(s.berakhir) : new Date();
  const end = new Date(base);
  const day = end.getDate();
  end.setDate(1);
  end.setMonth(end.getMonth() + 1);
  const lastDay = new Date(end.getFullYear(), end.getMonth() + 1, 0).getDate();
  end.setDate(Math.min(day, lastDay));
  const { error: updateError } = await db.from('subscriptions').update({
    paket: 'pro', status: 'aktif', mulai: stillPro ? s.mulai : new Date().toISOString(), berakhir: end.toISOString(), pengingat_dikirim_pada: null,
  }).eq('id', subscriptionId);
  if (updateError) throw new Error('Tidak dapat mengaktifkan paket Pro.');
}

/** Turunkan ke Gratis tanpa menghapus data. */
export async function downgrade(subscriptionId: number) {
  await supabaseAdmin().from('subscriptions').update({ paket: 'gratis', status: 'aktif', berakhir: null, pengingat_dikirim_pada: null }).eq('id', subscriptionId);
}
