import { ORIGIN, setupHarness, type Harness } from "../helpers";

const SLUG = "samurai-dream-cup-ii-2027";

let h: Harness;
// Batas kecil supaya bisa dicapai cepat; nilai production ada di DEFAULT_REQUEST_LIMITS.
beforeAll(async () => { h = await setupHarness({ requestLimits: { all: 5, write: 3, upload: 1 } }); });
afterAll(async () => { await h.close(); });

let ipSeq = 0;
/** IP berbeda per test supaya hitungan antar-test tidak saling memengaruhi. */
const freshIp = () => `198.51.100.${++ipSeq}`;

const get = (ip: string, url: string) => h.app.inject({ method: "GET", url, remoteAddress: ip });
const post = (ip: string, url: string, payload: Record<string, unknown> = {}) =>
  h.app.inject({ method: "POST", url, headers: { origin: ORIGIN }, remoteAddress: ip, payload });

describe("batas request umum per IP", () => {
  test("lewat batas -> 429 RATE_LIMITED dengan Retry-After; IP lain tidak terpengaruh", async () => {
    const ip = freshIp();
    for (let i = 0; i < 5; i++) expect((await get(ip, `/events/${SLUG}`)).statusCode).toBe(200);
    const blocked = await get(ip, `/events/${SLUG}`);
    expect(blocked.statusCode).toBe(429);
    expect(blocked.json().code).toBe("RATE_LIMITED");
    expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
    expect((await get(freshIp(), `/events/${SLUG}`)).statusCode).toBe(200);
  });

  test("/health tidak pernah dibatasi (probe kubelet)", async () => {
    const ip = freshIp();
    for (let i = 0; i < 10; i++) expect((await get(ip, "/health")).statusCode).not.toBe(429);
  });

  test("request tulis punya batas lebih ketat dari baca", async () => {
    const ip = freshIp();
    const login = () => post(ip, "/auth/dojo/login", { event_slug: SLUG, dojo_id: h.dojo1.dojoId, access_code: "SALAH" });
    for (let i = 0; i < 3; i++) expect((await login()).statusCode).not.toBe(429);
    expect((await login()).statusCode).toBe(429);
  });

  test("upload dibatasi sebelum cek sesi: spam tanpa login tidak sampai ke database", async () => {
    const ip = freshIp();
    expect((await post(ip, "/dojo/payments")).statusCode).toBe(401);
    expect((await post(ip, "/dojo/payments")).statusCode).toBe(429);
  });
});
