export function isMatchingPaymentStatus(payload: unknown, ref: string, amount: number): payload is Record<string, unknown> {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return false;
  const status = payload as Record<string, unknown>;
  return status.order_id === ref
    && typeof status.transaction_status === 'string'
    && Number(status.gross_amount) === amount;
}
