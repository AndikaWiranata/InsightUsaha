import { describe, expect, it } from 'vitest';
import { asUser, createUser, freshDb } from './db';

const USER_ID = '00000000-0000-0000-0000-000000000008';

describe('table grants', () => {
  it('lets signed-in users read their profile but keeps payment writes server-only', async () => {
    const db = await freshDb();
    await createUser(db, USER_ID, { nama: 'Pemilik', nama_usaha: 'Kedai' });

    await asUser(db, USER_ID, async () => {
      const { rows } = await db.query('select id from public.profiles where id = $1', [USER_ID]);
      expect(rows).toHaveLength(1);
      await expect(db.query(
        `insert into public.payments (subscription_id, jumlah, ref_gateway)
         select id, 49000, 'USER-CANNOT-WRITE' from public.subscriptions limit 1`,
      )).rejects.toThrow();
    });
  });

  it('lets the server role create payments and update subscriptions', async () => {
    const db = await freshDb();
    const businessId = await createUser(db, USER_ID, { nama: 'Pemilik', nama_usaha: 'Kedai' });
    const { rows } = await db.query<{ id: number }>(
      'select id from public.subscriptions where business_id = $1',
      [businessId],
    );

    await db.exec('set role service_role');
    try {
      await db.query(
        'insert into public.payments (subscription_id, jumlah, ref_gateway) values ($1, 49000, $2)',
        [rows[0].id, 'SERVER-CAN-WRITE'],
      );
      await db.query('update public.subscriptions set paket = $1 where id = $2', ['pro', rows[0].id]);
    } finally {
      await db.exec('reset role');
    }

    const payment = await db.query('select id from public.payments where ref_gateway = $1', ['SERVER-CAN-WRITE']);
    expect(payment.rows).toHaveLength(1);
  });
});
