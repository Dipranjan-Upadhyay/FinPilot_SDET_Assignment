// CSV builders for the admin import specs. Every call gets a unique id prefix, so reruns never collide.
export const TX_HEADER = 'transaction_id,account_id,instrument_id,transaction_type,trade_date,quantity,price,amount,status';

/**
 * Two rows for account A00002: `<id>A` is valid, `<id>B` references unknown instrument I9999
 * and must be rejected with its id listed in the reconciliation.
 */
export function mixedValidAndInvalidCsv(id = `UIE${Date.now()}`) {
  const csv = `${TX_HEADER}\n`
    + `${id}A,A00002,I0014,BUY,2026-08-01,1,10,10,SETTLED\n`
    + `${id}B,A00002,I9999,BUY,2026-08-01,1,10,10,SETTLED\n`;
  return { id, validId: `${id}A`, rejectedId: `${id}B`, csv };
}
