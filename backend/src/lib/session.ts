import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type Redis from "ioredis";
import { serviceUnavailable } from "./errors";

export const SESSION_COOKIE = "session_id";
export const COACH_SESSION_SECONDS = 24 * 60 * 60;
export const ADMIN_SESSION_SECONDS = 8 * 60 * 60;
export const ADMIN_IDLE_SECONDS = 30 * 60;

interface BaseSession {
  csrf_token: string;
  credential_version: number;
  created_at: string;
  expires_at: string;
}
export interface DojoSession extends BaseSession {
  role: "DOJO";
  event_id: string;
  dojo_id: string;
  dojo_registration_id: string;
}
export interface AdminSession extends BaseSession {
  role: "ADMIN";
  admin_user_id: string;
  admin_role: number;
  last_seen_at: string;
}
export type Session = DojoSession | AdminSession;
export type NewSession =
  | (Omit<DojoSession, keyof BaseSession> & { credential_version: number })
  | (Omit<AdminSession, keyof BaseSession | "last_seen_at"> & { credential_version: number });

// Redis hanya menyimpan hash token; token asli hanya ada di cookie HttpOnly.
const keyFor = (token: string) => `sess:${createHash("sha256").update(token).digest("hex")}`;

export function safeEqual(a: string, b: string): boolean {
  const ab = Buffer.from(a);
  const bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

export class SessionStore {
  constructor(private redis: Redis) {}

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch {
      // Fail closed: Redis bermasalah = tidak ada autentikasi, bukan bypass.
      throw serviceUnavailable();
    }
  }

  async create(data: NewSession, now: Date): Promise<{ token: string; session: Session; ttlSeconds: number }> {
    const ttlSeconds = data.role === "ADMIN" ? ADMIN_SESSION_SECONDS : COACH_SESSION_SECONDS;
    const token = randomBytes(32).toString("base64url");
    const session = {
      ...data,
      csrf_token: randomBytes(32).toString("base64url"),
      created_at: now.toISOString(),
      expires_at: new Date(now.getTime() + ttlSeconds * 1000).toISOString(),
      ...(data.role === "ADMIN" ? { last_seen_at: now.toISOString() } : {}),
    } as Session;
    await this.run(() => this.redis.set(keyFor(token), JSON.stringify(session), "EX", ttlSeconds));
    return { token, session, ttlSeconds };
  }

  /** Mengembalikan sesi valid atau null (kedaluwarsa/idle/tidak ada). */
  async get(token: string, now: Date): Promise<Session | null> {
    const raw = await this.run(() => this.redis.get(keyFor(token)));
    if (!raw) return null;
    let session: Session;
    try {
      session = JSON.parse(raw) as Session;
    } catch {
      return null;
    }
    const expires = new Date(session.expires_at).getTime();
    if (now.getTime() >= expires) {
      await this.destroy(token);
      return null;
    }
    if (session.role === "ADMIN") {
      const idleLimit = new Date(session.last_seen_at).getTime() + ADMIN_IDLE_SECONDS * 1000;
      if (now.getTime() >= idleLimit) {
        await this.destroy(token);
        return null;
      }
      session.last_seen_at = now.toISOString();
      const remainingMs = expires - now.getTime();
      // Batas absolut tetap; hanya last_seen yang diperbarui.
      await this.run(() => this.redis.set(keyFor(token), JSON.stringify(session), "PX", remainingMs));
    }
    return session;
  }

  async destroy(token: string): Promise<void> {
    await this.run(() => this.redis.del(keyFor(token)));
  }
}

export class LoginRateLimiter {
  constructor(private redis: Redis, private limit = 10, private windowSeconds = 15 * 60) {}

  /** true bila salah satu key sudah melewati batas. Kode akses tidak pernah dijadikan key. */
  async exceeded(keys: string[]): Promise<boolean> {
    try {
      for (const key of keys) {
        const k = `rl:login:${key}`;
        const count = await this.redis.incr(k);
        if (count === 1) await this.redis.expire(k, this.windowSeconds);
        if (count > this.limit) return true;
      }
      return false;
    } catch {
      throw serviceUnavailable();
    }
  }

}
