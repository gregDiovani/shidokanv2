import Redis from "ioredis";

export function createRedis(url: string): Redis {
  return new Redis(url, {
    // Gagal cepat saat Redis mati supaya request dijawab 503, bukan menggantung.
    enableOfflineQueue: false,
    maxRetriesPerRequest: 1,
    commandTimeout: 2000,
  });
}
