import { randomUUID } from "node:crypto";
import { Client } from "pg";
import RedisMock from "ioredis-mock";
import type Redis from "ioredis";
import type { RequestLimits } from "../src/lib/rate-limit";
import argon2 from "argon2";
import { createPool, withTransaction } from "../src/config/db";
import { loadEnv } from "../src/config/env";
import { buildApp } from "../src/app";
import { fixedClock } from "../src/lib/clock";
import { runMigrations } from "../src/db/migrate";
import { seedEventMaster } from "../src/db/master-data";
import type { TestHooks } from "../src/types";

export const ORIGIN = "http://localhost:3000";
export const DECL = { documents: true, handbook: true, data_accuracy: true };

export async function createTestDatabase() {
  const name = `t_${randomUUID().replace(/-/g, "").slice(0, 16)}`;
  const admin = new Client({ connectionString: process.env.TEST_PG_ADMIN_URL });
  await admin.connect();
  await admin.query(`CREATE DATABASE ${name}`);
  await admin.end();
  return process.env.TEST_PG_ADMIN_URL!.replace(/\/postgres$/, `/${name}`);
}

export interface Harness {
  app: Awaited<ReturnType<typeof buildApp>>;
  pool: ReturnType<typeof createPool>;
  redis: Redis;
  clock: { now: Date };
  hooks: TestHooks;
  eventId: string;
  dojo1: { dojoId: string; registrationId: string; code: string };
  dojo2: { dojoId: string; registrationId: string; code: string };
  ids: { categories: Record<string, string>; classes: Record<string, string>; packages: Record<string, string> };
  close(): Promise<void>;
}

/** Captcha palsu untuk test: token "ok" lolos, selain itu gagal. */
export const fakeCaptcha = { siteKey: "test-site-key", verify: async (token: string) => token === "ok" };

export async function setupHarness(
  opts: { redis?: Redis; captcha?: typeof fakeCaptcha | null; requestLimits?: RequestLimits | null } = {},
): Promise<Harness> {
  const url = await createTestDatabase();
  const pool = createPool(url);
  await runMigrations(pool);
  const eventId = await withTransaction(pool, (c) => seedEventMaster(c, { registrationStart: "2026-12-01T00:00:00Z" }));

  const mkDojo = async (code: string, name: string, accessCode: string) => {
    const dojoId = randomUUID();
    const registrationId = randomUUID();
    await pool.query(`INSERT INTO dojos (id, dojo_code, name, city, coach_name, phone) VALUES ($1,$2,$3,'Surabaya','Coach','08')`,
      [dojoId, code, name]);
    await pool.query(`INSERT INTO dojo_registrations (id, event_id, dojo_id, access_code) VALUES ($1,$2,$3,$4)`,
      [registrationId, eventId, dojoId, accessCode]);
    return { dojoId, registrationId, code: accessCode };
  };
  const dojo1 = await mkDojo("D01", "Lion Surabaya", "a".repeat(24));
  const dojo2 = await mkDojo("D02", "Musashi", "b".repeat(24));

  const hash = await argon2.hash("admin-password-123", { type: argon2.argon2id });
  await pool.query(`INSERT INTO admin_users (id, username, name, password_hash, role) VALUES ($1,'super','Super',$2,2)`, [randomUUID(), hash]);

  const categories: Record<string, string> = {};
  for (const r of (await pool.query(`SELECT id, code FROM event_categories`)).rows) categories[r.code] = r.id;
  const classes: Record<string, string> = {};
  for (const r of (await pool.query(`SELECT id, code FROM event_classes`)).rows) classes[r.code] = r.id;
  const packages: Record<string, string> = {};
  for (const r of (await pool.query(`SELECT id, pricing_type, category_count FROM event_pricing_packages`)).rows) {
    packages[`${r.pricing_type === 1 ? "EB" : "N"}${r.category_count}`] = r.id;
  }

  const clock = { now: new Date("2026-12-28T03:30:00Z") };
  const hooks: TestHooks = {};
  const redis = opts.redis ?? (new RedisMock() as unknown as Redis);
  const env = loadEnv({
    APP_ENV: "test", NODE_ENV: "test", DATABASE_URL: url, REDIS_URL: "redis://mock", APP_ORIGINS: ORIGIN, TZ: "UTC",
  });
  const app = await buildApp({ env, pool, redis, clock: fixedClock(() => clock.now), testHooks: hooks, captcha: opts.captcha === undefined ? fakeCaptcha : opts.captcha,
    // Test lain mengirim ratusan request dari satu IP; batas umum hanya aktif di test yang memintanya.
    requestLimits: opts.requestLimits ?? null, logger: false });
  await app.ready();

  return {
    app, pool, redis, clock, hooks, eventId, dojo1, dojo2,
    ids: { categories, classes, packages },
    async close() {
      await app.close();
      await pool.end();
      (redis as any).flushall?.();
    },
  };
}

export interface Agent {
  cookie: string;
  csrf: string;
  inject(method: string, url: string, payload?: unknown, headers?: Record<string, string>): Promise<any>;
}

function agentFrom(h: Harness, res: any): Agent {
  const setCookie = res.headers["set-cookie"];
  const cookie = (Array.isArray(setCookie) ? setCookie[0] : setCookie).split(";")[0];
  const csrf = res.json().csrf_token;
  return {
    cookie,
    csrf,
    inject: (method, url, payload, headers = {}) =>
      h.app.inject({
        method: method as any, url, payload: payload as any,
        headers: { cookie, "x-csrf-token": csrf, origin: ORIGIN, ...headers },
      }),
  };
}

export async function loginDojo(h: Harness, dojo = h.dojo1): Promise<Agent> {
  const res = await h.app.inject({
    method: "POST", url: "/auth/dojo/login", headers: { origin: ORIGIN },
    payload: { event_slug: "samurai-dream-cup-ii-2027", dojo_id: dojo.dojoId, access_code: dojo.code },
  });
  if (res.statusCode !== 200) throw new Error(`login gagal ${res.statusCode} ${res.body}`);
  return agentFrom(h, res);
}

export async function loginAdmin(h: Harness): Promise<Agent> {
  const res = await h.app.inject({
    method: "POST", url: "/auth/admin/login", headers: { origin: ORIGIN },
    payload: { username: "super", password: "admin-password-123" },
  });
  if (res.statusCode !== 200) throw new Error(`login admin gagal ${res.statusCode} ${res.body}`);
  return agentFrom(h, res);
}

export function athleteBody(h: Harness, over: Record<string, unknown> = {}) {
  return {
    id: randomUUID(),
    full_name: "Budi",
    birth_date: "2006-05-10", // usia 20 pada 2026-12-31
    gender: 1,
    weight: 55,
    tshirt_size: "L",
    categories: [{ event_category_id: h.ids.categories.KUMITE, event_class_id: h.ids.classes["14"] }],
    declarations: DECL,
    ...over,
  };
}

export function multipart(fields: Record<string, string>, file?: { name: string; data: Buffer; type?: string }) {
  const boundary = "----shidokanTestBoundary";
  const parts: Buffer[] = [];
  for (const [k, v] of Object.entries(fields)) {
    parts.push(Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="${k}"\r\n\r\n${v}\r\n`));
  }
  if (file) {
    parts.push(Buffer.from(
      `--${boundary}\r\nContent-Disposition: form-data; name="file"; filename="${file.name}"\r\nContent-Type: ${file.type ?? "application/octet-stream"}\r\n\r\n`,
    ));
    parts.push(file.data, Buffer.from("\r\n"));
  }
  parts.push(Buffer.from(`--${boundary}--\r\n`));
  return { payload: Buffer.concat(parts), contentType: `multipart/form-data; boundary=${boundary}` };
}

export const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("fake-png-body")]);
export const PDF = Buffer.from("%PDF-1.4\n% fake receipt\n");
