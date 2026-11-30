import { describe, expect, it } from 'vitest';
import { checkoutUrlMatchesMode } from '../src/lib/payment-mode';

describe('checkout URL mode', () => {
  it('does not reuse production checkout URLs in sandbox mode', () => {
    expect(checkoutUrlMatchesMode(
      'https://app.midtrans.com/snap/v4/redirection/token',
      'sandbox',
      'http://localhost:3000',
    )).toBe(false);
  });

  it('reuses checkout URLs only for the configured gateway mode', () => {
    expect(checkoutUrlMatchesMode(
      'https://app.sandbox.midtrans.com/snap/v4/redirection/token',
      'sandbox',
      'http://localhost:3000',
    )).toBe(true);
    expect(checkoutUrlMatchesMode(
      'https://app.midtrans.com/snap/v4/redirection/token',
      'production',
      'http://localhost:3000',
    )).toBe(true);
  });

  it('reuses local simulation URLs only for the current app origin', () => {
    expect(checkoutUrlMatchesMode(
      'http://localhost:3000/langganan/simulasi/ref',
      'simulation',
      'http://localhost:3000',
    )).toBe(true);
    expect(checkoutUrlMatchesMode(
      'https://app.midtrans.com/snap/v4/redirection/token',
      'simulation',
      'http://localhost:3000',
    )).toBe(false);
  });
});
