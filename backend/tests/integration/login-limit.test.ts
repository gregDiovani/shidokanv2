import { ORIGIN, setupHarness, type Harness } from "../helpers";

const SLUG = "samurai-dream-cup-ii-2027";

let h: Harness;
beforeAll(async () => { h = await setupHarness(); });
afterAll(async () => { await h.close(); });
beforeEach(async () => {
  const keys = await h.redis.keys("rl:login:*");
  if (keys.length) await h.redis.del(...keys);
});

let ipSeq = 0;
/** IP berbeda per test supaya hitungan per IP antar-test tidak saling memengaruhi. */
const freshIp = () => `203.0.113.${++ipSeq}`;

function dojoLogin(ip: string, code: string, captcha_token?: string, dojo = h.dojo1) {
  return h.app.inject({
    method: "POST", url: "/auth/dojo/login", headers: { origin: ORIGIN }, remoteAddress: ip,
    payload: { event_slug: SLUG, dojo_id: dojo.dojoId, access_code: code, ...(captcha_token ? { captcha_token } : {}) },
  });
}
function adminLogin(ip: string, password: string, captcha_token?: string) {
  return h.app.inject({
    method: "POST", url: "/auth/admin/login", headers: { origin: ORIGIN }, remoteAddress: ip,
    payload: { username: "super", password, ...(captcha_token ? { captcha_token } : {}) },
  });
}

describe("batas login & captcha", () => {
  test("login berhasil tidak dihitung: 15 kali login benar dari satu IP tetap 200", async () => {
    const ip = freshIp();
    for (let i = 0; i < 15; i++) expect((await dojoLogin(ip, h.dojo1.code)).statusCode).toBe(200);
  });

  test("salah 3 kali -> wajib captcha; token salah ditolak; token benar + kode benar masuk", async () => {
    const ip = freshIp();
    const r1 = await dojoLogin(ip, "SALAH-1");
    expect(r1.statusCode).toBe(401);
    expect(r1.json().details).toBeUndefined();
    await dojoLogin(ip, "SALAH-2");
    const r3 = await dojoLogin(ip, "SALAH-3");
    expect(r3.statusCode).toBe(401);
    expect(r3.json().details).toEqual({ captcha_site_key: "test-site-key" });

    // Kode benar pun ditolak tanpa captcha.
    const noToken = await dojoLogin(ip, h.dojo1.code);
    expect(noToken.statusCode).toBe(403);
    expect(noToken.json().code).toBe("CAPTCHA_REQUIRED");
    expect(noToken.json().details.captcha_site_key).toBe("test-site-key");

    const badToken = await dojoLogin(ip, h.dojo1.code, "palsu");
    expect(badToken.statusCode).toBe(403);
    expect(badToken.json().code).toBe("CAPTCHA_INVALID");

    expect((await dojoLogin(ip, h.dojo1.code, "ok")).statusCode).toBe(200);
  });

  test("captcha dihitung per akun: dojo yang diserang dari banyak IP tetap minta captcha", async () => {
    for (let i = 0; i < 3; i++) await dojoLogin(freshIp(), `SALAH-${i}`);
    const res = await dojoLogin(freshIp(), h.dojo1.code);
    expect(res.json().code).toBe("CAPTCHA_REQUIRED");
    // Dojo lain tidak ikut terkena.
    expect((await dojoLogin(freshIp(), h.dojo2.code, undefined, h.dojo2)).statusCode).toBe(200);
  });

  test("login berhasil menghapus hitungan akun", async () => {
    for (let i = 0; i < 3; i++) await dojoLogin(freshIp(), `SALAH-${i}`);
    expect((await dojoLogin(freshIp(), h.dojo1.code, "ok")).statusCode).toBe(200);
    expect((await dojoLogin(freshIp(), h.dojo1.code)).statusCode).toBe(200);
  });

  test("batas keras: 10 kali salah pada satu akun -> 429 walau captcha benar", async () => {
    for (let i = 0; i < 10; i++) {
      const res = await adminLogin(freshIp(), "salah-password", "ok");
      expect(res.statusCode).toBe(401);
    }
    const res = await adminLogin(freshIp(), "admin-password-123", "ok");
    expect(res.statusCode).toBe(429);
    expect(res.json().code).toBe("TOO_MANY_ATTEMPTS");
  });

  test("token captcha palsu dihitung sebagai percobaan gagal", async () => {
    const ip = freshIp();
    for (let i = 0; i < 3; i++) await adminLogin(ip, "salah");
    for (let i = 0; i < 7; i++) expect((await adminLogin(ip, "admin-password-123", "palsu")).json().code).toBe("CAPTCHA_INVALID");
    expect((await adminLogin(ip, "admin-password-123", "ok")).statusCode).toBe(429);
  });
});

describe("tanpa captcha dikonfigurasi", () => {
  let h2: Harness;
  beforeAll(async () => { h2 = await setupHarness({ captcha: null }); });
  afterAll(async () => { await h2.close(); });

  test("tidak meminta captcha, batas keras tetap berlaku", async () => {
    const login = (code: string) => h2.app.inject({
      method: "POST", url: "/auth/dojo/login", headers: { origin: ORIGIN }, remoteAddress: "198.51.100.7",
      payload: { event_slug: SLUG, dojo_id: h2.dojo1.dojoId, access_code: code },
    });
    for (let i = 0; i < 9; i++) {
      const res = await login("SALAH");
      expect(res.statusCode).toBe(401);
      expect(res.json().details).toBeUndefined();
    }
    expect((await login(h2.dojo1.code)).statusCode).toBe(200);
    for (let i = 0; i < 10; i++) await login("SALAH");
    expect((await login(h2.dojo1.code)).statusCode).toBe(429);
  });
});
