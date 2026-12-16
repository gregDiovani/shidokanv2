import Fastify, { type FastifyError } from "fastify";
import cookie from "@fastify/cookie";
import helmet from "@fastify/helmet";
import multipart from "@fastify/multipart";
import type { Pool } from "pg";
import type Redis from "ioredis";
import type { Env } from "./config/env";
import type { AppDeps, TestHooks } from "./types";
import { AppError } from "./lib/errors";
import { databaseClock, type Clock } from "./lib/clock";
import { LoginRateLimiter, SessionStore } from "./lib/session";
import { turnstileVerifier, type CaptchaVerifier } from "./lib/captcha";
import { DEFAULT_REQUEST_LIMITS, requestRateLimit, type RequestLimits } from "./lib/rate-limit";
import { originCheck } from "./modules/auth/auth.guard";
import authRoutes from "./modules/auth/auth.route";
import publicRoutes from "./modules/public/public.route";
import dojoRoutes from "./modules/dojo/dojo.route";
import adminRoutes from "./modules/admin/admin.route";

export interface BuildOptions {
  env: Env;
  pool: Pool;
  redis: Redis;
  clock?: Clock;
  testHooks?: TestHooks;
  /** Khusus test: pengganti Turnstile tanpa jaringan. */
  captcha?: CaptchaVerifier | null;
  /** Batas request per IP; null = nonaktif (test yang mengirim ratusan request dari satu IP). */
  requestLimits?: RequestLimits | null;
  logger?: boolean;
}

// Kode error koneksi Postgres/jaringan -> 503, bukan 500.
const UNAVAILABLE_CODES = new Set(["ECONNREFUSED", "ECONNRESET", "ETIMEDOUT", "57P01", "57P02", "57P03", "08000", "08001", "08003", "08006"]);

export async function buildApp(opts: BuildOptions) {
  if (opts.env.APP_ENV === "production" && (opts.clock || opts.testHooks || opts.captcha !== undefined || opts.requestLimits !== undefined)) {
    // Override jam dan fault injection tidak boleh ikut ke production.
    throw new Error("clock/testHooks override tidak diizinkan di production");
  }

  const deps: AppDeps = {
    env: opts.env,
    pool: opts.pool,
    redis: opts.redis,
    clock: opts.clock ?? databaseClock,
    sessions: new SessionStore(opts.redis),
    loginLimiter: new LoginRateLimiter(opts.redis),
    captcha: opts.captcha !== undefined
      ? opts.captcha
      : turnstileVerifier(opts.env.TURNSTILE_SITE_KEY, opts.env.TURNSTILE_SECRET_KEY),
    testHooks: opts.testHooks ?? {},
  };

  const app = Fastify({
    logger: opts.logger === false ? false : {
      level: opts.env.APP_ENV === "production" ? "info" : "debug",
      // Jangan pernah log cookie, header CSRF, atau body (berisi kode akses/password).
      redact: ["req.headers.cookie", "req.headers['x-csrf-token']", "res.headers['set-cookie']"],
    },
    // Di belakang Nginx: IP klien dari X-Forwarded-For untuk rate limit (lihat TRUST_PROXY).
    trustProxy: opts.env.TRUST_PROXY,
    bodyLimit: 64 * 1024,
    // Field tak dikenal (harga, package_id, timestamp klien) ditolak, bukan dibuang diam-diam.
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false, allErrors: false } },
  });

  await app.register(cookie);
  await app.register(helmet, { contentSecurityPolicy: false });
  await app.register(multipart, { limits: { fileSize: opts.env.RECEIPT_MAX_BYTES, files: 1 } });

  // Rate limit dulu: spam ditolak sebelum menyentuh sesi atau database.
  const limits = opts.requestLimits === undefined ? DEFAULT_REQUEST_LIMITS : opts.requestLimits;
  if (limits) app.addHook("onRequest", requestRateLimit(opts.redis, limits));
  app.addHook("onRequest", originCheck(deps));
  // Default: tidak di-cache (respons terautentikasi & file privat). Route publik yang aman di-cache
  // (mis. handbook PDF) menetapkan Cache-Control sendiri dan tidak ditimpa di sini.
  app.addHook("onSend", async (_req, reply) => {
    if (!reply.hasHeader("Cache-Control")) reply.header("Cache-Control", "no-store");
  });

  app.setErrorHandler((error: FastifyError | AppError | any, req, reply) => {
    if (error instanceof AppError) {
      return reply.code(error.statusCode).send({
        success: false, code: error.code, message: error.message, ...(error.details ? { details: error.details } : {}),
      });
    }
    if (error.validation) {
      return reply.code(400).send({ success: false, code: "VALIDATION_ERROR", message: error.message });
    }
    if (error.code === "23505") {
      return reply.code(409).send({ success: false, code: "DUPLICATE", message: "Data sudah ada" });
    }
    if (error.code === "23503" || error.code === "23514" || error.code === "22P02") {
      return reply.code(400).send({ success: false, code: "CONSTRAINT_VIOLATION", message: "Data tidak valid" });
    }
    if (UNAVAILABLE_CODES.has(error.code) || /Connection terminated|connect ECONNREFUSED/i.test(error.message ?? "")) {
      req.log.error({ code: error.code }, "Database tidak tersedia");
      return reply.code(503).send({ success: false, code: "SERVICE_UNAVAILABLE", message: "Layanan sementara tidak tersedia, coba lagi" });
    }
    const status = error.statusCode && error.statusCode < 500 ? error.statusCode : 500;
    if (status >= 500) req.log.error(error);
    return reply.code(status).send({
      success: false,
      code: status >= 500 ? "INTERNAL_ERROR" : error.code ?? "ERROR",
      message: status >= 500 ? "Terjadi kesalahan server" : error.message,
    });
  });

  app.register(publicRoutes, { prefix: "/events", deps });
  app.register(authRoutes, { prefix: "/auth", deps });
  app.register(dojoRoutes, { prefix: "/dojo", deps });
  app.register(adminRoutes, { prefix: "/admin", deps });

  // Health ringan untuk Compose/uptime; menyebut identitas environment tanpa rahasia.
  app.get("/health", async (_req, reply) => {
    let db = "ok";
    let redis = "ok";
    let database: string | null = null;
    try {
      const { rows } = await deps.pool.query("SELECT current_database() AS db");
      database = rows[0].db;
    } catch { db = "error"; }
    try { await deps.redis.ping(); } catch { redis = "error"; }
    const ok = db === "ok" && redis === "ok";
    return reply.code(ok ? 200 : 503).send({ status: ok ? "ok" : "degraded", app_env: deps.env.APP_ENV, database, db, redis });
  });

  return app;
}
