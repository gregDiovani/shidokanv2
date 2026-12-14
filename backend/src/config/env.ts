import dotenv from "dotenv";

// Hanya file .env lokal backend ini; di container nilai datang dari environment Compose.
dotenv.config();

export type AppEnv = "local" | "test" | "staging" | "production";

export interface Env {
  NODE_ENV: string;
  APP_ENV: AppEnv;
  PORT: number;
  HOST: string;
  DATABASE_URL: string;
  REDIS_URL: string;
  APP_ORIGINS: string[];
  CHAOS_ENABLED: boolean;
  RECEIPT_MAX_BYTES: number;
  /** Cookie Secure wajib di host HTTPS (staging/production). */
  COOKIE_SECURE: boolean;
  /**
   * Alamat proxy yang dipercaya untuk X-Forwarded-For (IP/CIDR, dipisah koma), atau false.
   * Di k3s, Nginx host masuk lewat jaringan cluster (mis. 10.42.0.0/16), bukan 127.0.0.1.
   */
  TRUST_PROXY: string | false;
  /** Cloudflare Turnstile; keduanya kosong = captcha nonaktif (batas percobaan tetap berlaku). */
  TURNSTILE_SITE_KEY?: string;
  TURNSTILE_SECRET_KEY?: string;
}

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const appEnv = (source.APP_ENV ?? "local") as AppEnv;
  if (!["local", "test", "staging", "production"].includes(appEnv)) {
    throw new Error(`APP_ENV tidak valid: ${appEnv}`);
  }

  const chaos = source.CHAOS_ENABLED === "true";
  // Spec: production wajib menolak start bila chaos mode aktif.
  if (appEnv === "production" && chaos) {
    throw new Error("CHAOS_ENABLED tidak boleh true di production");
  }

  const required = ["DATABASE_URL", "REDIS_URL"] as const;
  for (const key of required) {
    if (!source[key]) throw new Error(`${key} wajib diisi`);
  }

  // Semua perbandingan deadline dilakukan di UTC; proses Node juga dipaksa UTC.
  if (source.TZ && source.TZ !== "UTC") {
    throw new Error("TZ harus UTC");
  }

  const origins = (source.APP_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
  if (origins.length === 0) throw new Error("APP_ORIGINS wajib diisi");
  if (appEnv === "staging" || appEnv === "production") {
    if (origins.some((o) => !o.startsWith("https://"))) {
      throw new Error("APP_ORIGINS di staging/production wajib HTTPS");
    }
  }

  const behindProxy = appEnv === "staging" || appEnv === "production";
  const trustProxy = source.TRUST_PROXY?.trim();
  const turnstileSite = source.TURNSTILE_SITE_KEY?.trim() || undefined;
  const turnstileSecret = source.TURNSTILE_SECRET_KEY?.trim() || undefined;
  if (!!turnstileSite !== !!turnstileSecret) {
    throw new Error("TURNSTILE_SITE_KEY dan TURNSTILE_SECRET_KEY harus diisi berpasangan");
  }

  return {
    NODE_ENV: source.NODE_ENV ?? "development",
    APP_ENV: appEnv,
    PORT: Number(source.PORT ?? 4000),
    HOST: source.HOST ?? "127.0.0.1",
    DATABASE_URL: source.DATABASE_URL!,
    REDIS_URL: source.REDIS_URL!,
    APP_ORIGINS: origins,
    CHAOS_ENABLED: chaos,
    RECEIPT_MAX_BYTES: Number(source.RECEIPT_MAX_BYTES ?? 5 * 1024 * 1024),
    COOKIE_SECURE: behindProxy,
    TRUST_PROXY: trustProxy === "false" ? false : trustProxy || (behindProxy ? "127.0.0.1" : false),
    TURNSTILE_SITE_KEY: turnstileSite,
    TURNSTILE_SECRET_KEY: turnstileSecret,
  };
}
