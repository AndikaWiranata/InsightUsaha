import type { Metadata } from 'next';
import Link from 'next/link';
import { ThemeToggle } from '@/components/client';

export const metadata: Metadata = { title: 'Konfigurasi Supabase' };

export default function SetupEnvPage() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-10 sm:px-6">
      <div className="mb-4 flex justify-end"><ThemeToggle /></div>
      <section className="card" aria-labelledby="setup-title">
        <p className="text-sm font-semibold text-brand">Konfigurasi aplikasi</p>
        <h1 id="setup-title" className="mt-2 text-2xl font-extrabold tracking-tight">Supabase belum terhubung</h1>
        <p className="mt-3 text-ink-2">
          Tambahkan nilai project Supabase agar halaman masuk, langganan, dan pembayaran dapat berjalan.
        </p>

        <ol className="mt-6 space-y-4">
          <li className="border-t border-line pt-4">
            <span className="font-bold">1. Jalankan SQL proyek</span>
            <p className="mt-1 text-sm text-ink-2">Di Supabase SQL Editor, jalankan <code>supabase/setup-semua.sql</code>.</p>
          </li>
          <li className="border-t border-line pt-4">
            <span className="font-bold">2. Buat file lingkungan lokal</span>
            <p className="mt-1 text-sm text-ink-2">Salin <code>.env.example</code> menjadi <code>.env.local</code> di folder <code>webapp</code>.</p>
          </li>
          <li className="border-t border-line pt-4">
            <span className="font-bold">3. Isi kunci project</span>
            <p className="mt-1 text-sm text-ink-2">
              Masukkan URL dasar project, publishable key, dan secret key. URL harus seperti <code>https://project-ref.supabase.co</code>,
              tanpa tambahan <code>/rest/v1</code>.
            </p>
          </li>
        </ol>

        <div className="mt-6 flex flex-col gap-2 sm:flex-row">
          <a href="/setup-env" className="btn-primary">Coba lagi</a>
          <Link href="/privasi" className="btn-secondary">Baca privasi</Link>
        </div>
      </section>
    </main>
  );
}
