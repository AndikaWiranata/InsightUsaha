'use server';

import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { getAccount } from '@/lib/session';
import { supabaseAdmin } from '@/lib/supabase/server';
import { createCheckout, handleNotification, simulated, syncPaymentStatus } from '@/lib/payment';

export async function checkout() {
  const acc = await getAccount();
  const h = await headers();
  let url: string;
  try {
    url = await createCheckout(acc.business.id, { nama: acc.nama, email: acc.email }, `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`);
  } catch {
    redirect('/langganan?status=gagal');
  }
  redirect(url);
}

export async function checkPayment(form: FormData) {
  const ref = String(form.get('ref') ?? '');
  if (!/^IU-[a-zA-Z0-9-]{1,96}$/.test(ref)) redirect('/langganan?paymentStatus=tidak_ditemukan');
  const acc = await getAccount();
  let status;
  try {
    status = await syncPaymentStatus(ref, acc.business.id);
  } catch (error) {
    console.error('Gagal memeriksa status pembayaran:', error);
    redirect('/langganan?paymentStatus=perlu_diperiksa');
  }
  revalidatePath('/', 'layout');
  redirect(`/langganan?paymentStatus=${status}`);
}

const METODE = ['qris', 'gopay', 'shopeepay', 'bank_transfer', 'batal'];

/** Halaman simulasi gateway (hanya tanpa MIDTRANS_SERVER_KEY). Tagihan harus milik usaha pengguna. */
export async function simulatePay(ref: string, form: FormData) {
  if (!simulated()) redirect('/langganan');
  const metode = String(form.get('metode'));
  if (!METODE.includes(metode)) redirect('/langganan');
  const acc = await getAccount();
  const db = supabaseAdmin();
  const { data } = await db.from('payments').select('id, subscriptions!inner(business_id)').eq('ref_gateway', ref)
    .eq('subscriptions.business_id', acc.business.id).maybeSingle();
  if (!data) redirect('/langganan');
  await handleNotification({ order_id: ref, transaction_status: metode === 'batal' ? 'cancel' : 'settlement',
    payment_type: metode === 'batal' ? null : metode, fraud_status: 'accept', simulasi: true,
    gross_amount: 49000, status_code: metode === 'batal' ? '202' : '200' });
  revalidatePath('/', 'layout');
  redirect(`/langganan?status=${metode === 'batal' ? 'batal' : 'lunas'}`);
}
