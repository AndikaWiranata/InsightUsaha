export type CheckoutMode = 'simulation' | 'sandbox' | 'production';

export function checkoutUrlMatchesMode(url: string, mode: CheckoutMode, origin: string) {
  try {
    const checkout = new URL(url);
    if (mode === 'simulation') {
      const app = new URL(origin);
      return checkout.origin === app.origin && checkout.pathname.startsWith('/langganan/simulasi/');
    }

    return checkout.protocol === 'https:'
      && checkout.hostname === (mode === 'production' ? 'app.midtrans.com' : 'app.sandbox.midtrans.com');
  } catch {
    return false;
  }
}
