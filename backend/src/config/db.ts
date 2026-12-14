import { Pool, PoolClient, types } from "pg";

// DATE dikembalikan apa adanya (YYYY-MM-DD) supaya tanggal lahir tidak bergeser zona waktu.
types.setTypeParser(1082, (v) => v);
// BIGINT harga dalam rupiah aman sebagai Number (jauh di bawah 2^53).
types.setTypeParser(20, (v) => Number(v));
// NUMERIC(5,2) berat badan.
types.setTypeParser(1700, (v) => Number(v));

export function createPool(connectionString: string): Pool {
  const pool = new Pool({
    connectionString,
    // Setiap koneksi wajib UTC agar NOW()/TIMESTAMPTZ konsisten dengan backend.
    options: "-c TimeZone=UTC",
    max: 10,
    connectionTimeoutMillis: 5000,
    // Koneksi yang mati diam-diam (mis. jaringan pod putus) terdeteksi lebih cepat.
    keepAlive: true,
  });
  // Koneksi idle yang terputus (Postgres restart/failover) memancarkan 'error' di pool.
  // Tanpa listener, Node menganggapnya error tak tertangani dan seluruh backend mati.
  // Pool sudah membuang koneksi itu sendiri; request berikutnya membuka koneksi baru.
  pool.on("error", (err) => {
    console.error("Postgres: koneksi idle terputus:", err.message);
  });
  return pool;
}

/** Menjalankan fn di dalam satu transaksi; rollback bila ada error apa pun. */
export async function withTransaction<T>(
  pool: Pool,
  fn: (client: PoolClient) => Promise<T>,
): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const result = await fn(client);
    await client.query("COMMIT");
    return result;
  } catch (err) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
