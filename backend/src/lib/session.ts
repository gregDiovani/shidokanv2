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
  const bufA = Buffer.from(a);
  const bufB = Buffer.from(b);
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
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

export interface LoginLimitState {
  /** Sudah mencapai batas keras: tolak 429 walau captcha benar. */
  blocked: boolean;
  /** Sudah beberapa kali salah: wajib captcha (bila captcha dikonfigurasi). */
  captcha: boolean;
}

/**
 * Batas percobaan login. Hanya login GAGAL yang dihitung, per IP dan per akun (dojo/username),
 * dalam jendela 15 menit. Login berhasil menghapus hitungan akun itu.
 * Batas IP lebih longgar karena beberapa pelatih bisa memakai jaringan yang sama (wifi dojo/sekolah).
 * Kode akses/password tidak pernah dijadikan key.
 */
export class LoginRateLimiter {
  constructor(
    private redis: Redis,
    private limits = { captchaAfter: 3, account: 10, ip: 30 },
    private windowSeconds = 15 * 60,
  ) {}

  private keys(ip: string, account: string) {
    return { ip: `rl:login:ip:${ip}`, account: `rl:login:${account}` };
  }

  private state(ipCount: number, accountCount: number): LoginLimitState {
    return {
      blocked: ipCount >= this.limits.ip || accountCount >= this.limits.account,
      captcha: ipCount >= this.limits.captchaAfter || accountCount >= this.limits.captchaAfter,
    };
  }

  async check(ip: string, account: string): Promise<LoginLimitState> {
    const keys = this.keys(ip, account);
    try {
      const [ipCount, accountCount] = await this.redis.mget(keys.ip, keys.account);
      return this.state(Number(ipCount ?? 0), Number(accountCount ?? 0));
    } catch {
      throw serviceUnavailable();
    }
  }

  async fail(ip: string, account: string): Promise<LoginLimitState> {
    const keys = this.keys(ip, account);
    try {
      const counts: number[] = [];
      for (const key of [keys.ip, keys.account]) {
        const count = await this.redis.incr(key);
        if (count === 1) await this.redis.expire(key, this.windowSeconds);
        counts.push(count);
      }
      return this.state(counts[0], counts[1]);
    } catch {
      throw serviceUnavailable();
    }
  }

  /** Login berhasil: hitungan akun dihapus. Hitungan IP dibiarkan habis sendiri. */
  async succeed(account: string): Promise<void> {
    try {
      await this.redis.del(`rl:login:${account}`);
    } catch {
      // Sesi sudah dibuat; gagal menghapus hitungan tidak perlu menggagalkan login.
    }
  }
}
