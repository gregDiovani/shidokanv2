import type { Pool } from "pg";
import type Redis from "ioredis";
import type { Env } from "./config/env";
import type { Clock } from "./lib/clock";
import type { Session, SessionStore, LoginRateLimiter } from "./lib/session";
import type { CaptchaVerifier } from "./lib/captcha";

/** Hook khusus test untuk menyuntik kegagalan di tengah transaksi; tidak terhubung ke route mana pun. */
export interface TestHooks {
  afterCategoriesWritten?: () => Promise<void>;
}

export interface AppDeps {
  env: Env;
  pool: Pool;
  redis: Redis;
  clock: Clock;
  sessions: SessionStore;
  loginLimiter: LoginRateLimiter;
  /** null = captcha belum dikonfigurasi. */
  captcha: CaptchaVerifier | null;
  testHooks: TestHooks;
}

declare module "fastify" {
  interface FastifyRequest {
    auth?: Session;
  }
}
