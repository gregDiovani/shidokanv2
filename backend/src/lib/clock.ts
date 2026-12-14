import type { PoolClient } from "pg";

/**
 * Sumber waktu otoritatif. Default membaca clock_timestamp() Postgres setelah lock
 * diperoleh (NOW() = awal transaksi, bisa basi bila menunggu lock).
 * Override hanya lewat buildApp() di test; tidak ada route untuk mengubah jam.
 */
export interface Clock {
  now(client?: PoolClient): Promise<Date>;
}

export const databaseClock: Clock = {
  async now(client?: PoolClient) {
    if (!client) return new Date();
    const { rows } = await client.query<{ now: Date }>("SELECT clock_timestamp() AS now");
    return rows[0].now;
  },
};

export function fixedClock(getNow: () => Date): Clock {
  return { now: async () => getNow() };
}
