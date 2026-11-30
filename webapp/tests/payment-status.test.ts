import { describe, expect, it } from 'vitest';
import { isMatchingPaymentStatus } from '../src/lib/payment-status';

describe('Midtrans payment status validation', () => {
  it('accepts a status response for the matching invoice and amount', () => {
    expect(isMatchingPaymentStatus({
      order_id: 'IU-1-test-AB12',
      gross_amount: '49000.00',
      transaction_status: 'settlement',
    }, 'IU-1-test-AB12', 49000)).toBe(true);
  });

  it('rejects a response for a different invoice or amount', () => {
    const response = {
      order_id: 'IU-1-test-AB12',
      gross_amount: '49000.00',
      transaction_status: 'settlement',
    };
    expect(isMatchingPaymentStatus(response, 'IU-2-other-CD34', 49000)).toBe(false);
    expect(isMatchingPaymentStatus(response, 'IU-1-test-AB12', 50000)).toBe(false);
    expect(isMatchingPaymentStatus(null, 'IU-1-test-AB12', 49000)).toBe(false);
  });
});
