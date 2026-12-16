import type { FastifyReply, FastifyRequest } from "fastify";
import type Redis from "ioredis";
import { AppError } from "./errors";

/** Batas per IP per menit. Login punya batas sendiri (LoginRateLimiter); ini lapisan umum anti-spam. */
export interface RequestLimits {
  /** Semua request (baca + tulis). Longgar karena satu wifi dojo/sekolah bisa dipakai beberapa pelatih. */
  all: number;
  /** POST/PATCH/PUT/DELETE: simpan/hapus atlet, kontak, dll. */
  write: number;
  /** Upload file (bukti transfer, handbook): paling mahal (sampai 5–20 MB masuk database). */
  upload: number;
}

export const DEFAULT_REQUEST_LIMITS: RequestLimits = { all: 300, write: 60, upload: 10 };

const WINDOW_SECONDS = 60;
const UPLOAD_ROUTES = new Set(["POST /dojo/payments", "POST /admin/events/:id/handbook"]);
// Probe kubelet/uptime memanggil /health terus-menerus dari IP yang sama; tidak boleh terkena batas.
const EXEMPT_ROUTES = new Set(["GET /health"]);

/**
 * Hook onRequest: hitung request per IP dalam jendela 1 menit di Redis, supaya dua replika berbagi hitungan.
 * Bila Redis error, request DILOLOSKAN (fail-open): batas ini hanya pelindung tambahan, dan menolak
 * semua request karena Redis sesaat bermasalah lebih merugikan pendaftar daripada spam sesaat.
 */
export function requestRateLimit(redis: Redis, limits: RequestLimits) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const route = `${req.method} ${req.routeOptions?.url ?? req.url}`;
    if (EXEMPT_ROUTES.has(route)) return;

    const buckets: [string, number][] = [["all", limits.all]];
    if (req.method !== "GET" && req.method !== "HEAD" && req.method !== "OPTIONS") buckets.push(["write", limits.write]);
    if (UPLOAD_ROUTES.has(route)) buckets.push(["upload", limits.upload]);

    for (const [bucket, max] of buckets) {
      const key = `rl:req:${bucket}:${req.ip}`;
      let count: number;
      try {
        count = await redis.incr(key);
        if (count === 1) await redis.expire(key, WINDOW_SECONDS);
      } catch {
        return;
      }
      if (count > max) {
        const ttl = await redis.ttl(key).catch(() => WINDOW_SECONDS);
        reply.header("Retry-After", String(ttl > 0 ? ttl : WINDOW_SECONDS));
        req.log.warn({ bucket, count }, "rate limit request terlampaui");
        throw new AppError(429, "RATE_LIMITED", "Terlalu banyak permintaan. Tunggu sebentar lalu coba lagi.");
      }
    }
  };
}
