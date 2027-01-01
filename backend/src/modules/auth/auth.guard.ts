import type { FastifyReply, FastifyRequest } from "fastify";
import type { AppDeps } from "../../types";
import { AppError, forbidden, serviceUnavailable, unauthorized } from "../../lib/errors";
import { SESSION_COOKIE, safeEqual, type Session } from "../../lib/session";

const MUTATING = new Set(["POST", "PUT", "PATCH", "DELETE"]);

export function cookieOptions(deps: AppDeps, maxAgeSeconds?: number) {
  return {
    httpOnly: true,
    secure: deps.env.COOKIE_SECURE,
    sameSite: "lax" as const,
    path: "/",
    // Host-only: sengaja tanpa domain agar cookie tidak terbagi ke subdomain lain.
    ...(maxAgeSeconds ? { maxAge: maxAgeSeconds } : {}),
  };
}

/**
 * Cek Origin untuk semua request yang mengubah data (termasuk login).
 * Di staging/production Origin wajib ada; lokal/test boleh tanpa Origin (curl/test runner).
 */
export function originCheck(deps: AppDeps) {
  return async (req: FastifyRequest) => {
    if (!MUTATING.has(req.method)) return;
    const origin = req.headers.origin;
    if (!origin) {
      if (deps.env.APP_ENV === "staging" || deps.env.APP_ENV === "production") {
        throw forbidden("Origin tidak valid");
      }
      return;
    }
    if (!deps.env.APP_ORIGINS.includes(origin)) throw forbidden("Origin tidak valid");
  };
}

/** Validasi ulang sesi ke PostgreSQL: akun/event/dojo aktif dan credential_version terkini. */
async function isSessionStillValid(deps: AppDeps, session: Session): Promise<boolean> {
  try {
    if (session.role === "DOJO") {
      const { rows } = await deps.pool.query(
        `SELECT dr.credential_version, dr.access_enabled, d.is_active AS dojo_active, e.is_active AS event_active
           FROM dojo_registrations dr
           JOIN dojos d ON d.id = dr.dojo_id
           JOIN events e ON e.id = dr.event_id
          WHERE dr.id = $1 AND dr.event_id = $2 AND dr.dojo_id = $3`,
        [session.dojo_registration_id, session.event_id, session.dojo_id],
      );
      const dojoAccess = rows[0];
      return !!dojoAccess && dojoAccess.access_enabled && dojoAccess.dojo_active && dojoAccess.event_active &&
        dojoAccess.credential_version === session.credential_version;
    }
    const { rows } = await deps.pool.query(
      `SELECT is_active, credential_version, role FROM admin_users WHERE id = $1`,
      [session.admin_user_id],
    );
    const admin = rows[0];
    if (!admin || !admin.is_active || admin.credential_version !== session.credential_version) return false;
    session.admin_role = admin.role;
    return true;
  } catch {
    // DB tidak bisa memastikan kredensial -> fail closed.
    throw serviceUnavailable();
  }
}

export function authenticate(deps: AppDeps, role: "DOJO" | "ADMIN" | "ANY", minAdminRole = 1) {
  return async (req: FastifyRequest, reply: FastifyReply) => {
    const token = req.cookies[SESSION_COOKIE];
    if (!token) throw unauthorized();

    const now = await deps.clock.now();
    const session = await deps.sessions.get(token, now);
    if (!session) {
      reply.clearCookie(SESSION_COOKIE, cookieOptions(deps));
      throw unauthorized();
    }
    if (!(await isSessionStillValid(deps, session))) {
      await deps.sessions.destroy(token);
      reply.clearCookie(SESSION_COOKIE, cookieOptions(deps));
      throw unauthorized();
    }
    if (role !== "ANY" && session.role !== role) throw forbidden();
    if (session.role === "ADMIN" && session.admin_role < minAdminRole) throw forbidden();

    if (MUTATING.has(req.method)) {
      const csrf = req.headers["x-csrf-token"];
      if (typeof csrf !== "string" || !safeEqual(csrf, session.csrf_token)) {
        throw new AppError(403, "CSRF_INVALID", "Token CSRF tidak valid");
      }
    }
    req.auth = session;
  };
}
