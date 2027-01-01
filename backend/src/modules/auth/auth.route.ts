import type { FastifyInstance, FastifyRequest } from "fastify";
import argon2 from "argon2";
import type { AppDeps } from "../../types";
import { AppError, serviceUnavailable, unauthorized } from "../../lib/errors";
import { SESSION_COOKIE, safeEqual, type NewSession, type Session } from "../../lib/session";
import { authenticate, cookieOptions } from "./auth.guard";
import { normalizeAccessCode } from "../../lib/access-code";

// Hash dummy agar waktu respons username tidak dikenal mirip dengan password salah.
let dummyHash: Promise<string> | null = null;
const getDummyHash = () => (dummyHash ??= argon2.hash("dummy-password-for-timing", { type: argon2.argon2id }));

function sessionView(session: Session) {
  const base = { role: session.role, csrf_token: session.csrf_token, expires_at: session.expires_at };
  if (session.role === "DOJO") {
    return {
      ...base,
      scope: {
        event_id: session.event_id,
        dojo_id: session.dojo_id,
        dojo_registration_id: session.dojo_registration_id,
      },
    };
  }
  return { ...base, scope: { admin_user_id: session.admin_user_id, admin_role: session.admin_role } };
}

export default async function authRoutes(app: FastifyInstance, opts: { deps: AppDeps }) {
  const { deps } = opts;

  /**
   * Sebelum cek kredensial: tolak bila sudah diblokir; minta captcha bila sudah beberapa kali salah.
   * site key ikut di detail error supaya frontend langsung bisa menampilkan widget.
   */
  async function guardLogin(req: FastifyRequest, account: string, token?: string) {
    const limitState = await deps.loginLimiter.check(req.ip, account);
    if (limitState.blocked) throw new AppError(429, "TOO_MANY_ATTEMPTS", "Terlalu banyak percobaan salah, coba lagi 15 menit lagi");
    if (!limitState.captcha || !deps.captcha) return;
    const details = { captcha_site_key: deps.captcha.siteKey };
    if (!token) {
      throw new AppError(403, "CAPTCHA_REQUIRED", "Selesaikan verifikasi keamanan dulu, lalu coba lagi", details);
    }
    if (!(await deps.captcha.verify(token, req.ip))) {
      // Token palsu/basi dihitung sebagai percobaan gagal, supaya tidak bisa dipakai untuk menebak tanpa batas.
      await deps.loginLimiter.fail(req.ip, account);
      throw new AppError(403, "CAPTCHA_INVALID", "Verifikasi keamanan gagal, ulangi lagi", details);
    }
  }

  /** Kredensial salah: hitung, lalu 401 generik (beserta site key bila mulai sekarang perlu captcha). */
  async function loginFailed(req: FastifyRequest, account: string): Promise<never> {
    const limitState = await deps.loginLimiter.fail(req.ip, account);
    const err = unauthorized();
    if (limitState.captcha && deps.captcha) err.details = { captcha_site_key: deps.captcha.siteKey };
    throw err;
  }

  async function startSession(req: FastifyRequest, reply: any, data: NewSession) {
    // Cegah session fixation: sesi lama di browser ini dicabut sebelum membuat yang baru.
    const old = req.cookies[SESSION_COOKIE];
    if (old) await deps.sessions.destroy(old);
    const { token, session, ttlSeconds } = await deps.sessions.create(data, await deps.clock.now());
    reply.setCookie(SESSION_COOKIE, token, cookieOptions(deps, ttlSeconds));
    return sessionView(session);
  }

  app.post("/dojo/login", {
    schema: {
      body: {
        type: "object",
        required: ["event_slug", "dojo_id", "access_code"],
        additionalProperties: false,
        properties: {
          event_slug: { type: "string", minLength: 1, maxLength: 150 },
          dojo_id: { type: "string", format: "uuid" },
          access_code: { type: "string", minLength: 1, maxLength: 64 },
          captcha_token: { type: "string", minLength: 1, maxLength: 2048 },
        },
      },
    },
  }, async (req, reply) => {
    const body = req.body as { event_slug: string; dojo_id: string; access_code: string; captcha_token?: string };
    const account = `dojo:${body.event_slug}:${body.dojo_id}`;
    await guardLogin(req, account, body.captcha_token);
    let row: any;
    try {
      const { rows } = await deps.pool.query(
        `SELECT dr.id AS dojo_registration_id, dr.access_code, dr.credential_version,
                e.id AS event_id, e.name AS event_name, d.id AS dojo_id, d.name AS dojo_name
           FROM dojo_registrations dr
           JOIN events e ON e.id = dr.event_id AND e.is_active
           JOIN dojos d ON d.id = dr.dojo_id AND d.is_active
          WHERE e.slug = $1 AND d.id = $2 AND dr.access_enabled`,
        [body.event_slug, body.dojo_id],
      );
      row = rows[0];
    } catch {
      throw serviceUnavailable();
    }
    // Pesan 401 generik: tidak membedakan dojo tidak ada vs kode salah.
    if (!row || !safeEqual(normalizeAccessCode(row.access_code), normalizeAccessCode(body.access_code))) {
      await loginFailed(req, account);
    }
    await deps.loginLimiter.succeed(account);

    const view = await startSession(req, reply, {
      role: "DOJO",
      event_id: row.event_id,
      dojo_id: row.dojo_id,
      dojo_registration_id: row.dojo_registration_id,
      credential_version: row.credential_version,
    });
    return { ...view, event: { id: row.event_id, name: row.event_name }, dojo: { id: row.dojo_id, name: row.dojo_name } };
  });

  app.post("/admin/login", {
    schema: {
      body: {
        type: "object",
        required: ["username", "password"],
        additionalProperties: false,
        properties: {
          username: { type: "string", minLength: 1, maxLength: 100 },
          password: { type: "string", minLength: 1, maxLength: 200 },
          captcha_token: { type: "string", minLength: 1, maxLength: 2048 },
        },
      },
    },
  }, async (req, reply) => {
    const body = req.body as { username: string; password: string; captcha_token?: string };
    const username = body.username.trim().toLowerCase();
    const account = `admin:${username}`;
    await guardLogin(req, account, body.captcha_token);
    let row: any;
    try {
      const { rows } = await deps.pool.query(
        `SELECT id, name, role, password_hash, credential_version
           FROM admin_users WHERE lower(username) = $1 AND is_active`,
        [username],
      );
      row = rows[0];
    } catch {
      throw serviceUnavailable();
    }
    const ok = row
      ? await argon2.verify(row.password_hash, body.password)
      : (await argon2.verify(await getDummyHash(), body.password), false);
    if (!ok) await loginFailed(req, account);
    await deps.loginLimiter.succeed(account);

    const view = await startSession(req, reply, {
      role: "ADMIN",
      admin_user_id: row.id,
      admin_role: row.role,
      credential_version: row.credential_version,
    });
    return { ...view, admin: { id: row.id, name: row.name, role: row.role } };
  });

  app.post("/logout", { preHandler: authenticate(deps, "ANY") }, async (req, reply) => {
    await deps.sessions.destroy(req.cookies[SESSION_COOKIE]!);
    reply.clearCookie(SESSION_COOKIE, cookieOptions(deps));
    return { success: true };
  });

  app.get("/session", { preHandler: authenticate(deps, "ANY") }, async (req) => sessionView(req.auth!));
}
