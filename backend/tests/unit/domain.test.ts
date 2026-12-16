import { ageOn, currentPeriod, decidePricingType, detectReceiptMime, isClassEligible, isValidDateString, receiptFileName } from "../../src/lib/domain";
import { KATA, KICKBOXING, KUMITE, PACKAGES } from "../../src/db/master-data";
import { loadEnv } from "../../src/config/env";

const event = {
  registration_start: new Date("2026-12-01T00:00:00Z"),
  early_bird_end: new Date("2026-12-31T17:00:00Z"),
  registration_end: new Date("2027-01-15T17:00:00Z"),
};
const price = (type: 1 | 2, count: number) => PACKAGES.find(([t, c]) => t === type && c === count)![2];

describe("periode pendaftaran (batas eksklusif UTC)", () => {
  it("1 ms sebelum batas Early Bird masih Early Bird", () => {
    expect(currentPeriod(event, new Date("2026-12-31T16:59:59.999Z"))).toEqual({ open: true, pricingType: 1 });
  });
  it("tepat di batas Early Bird menjadi Normal", () => {
    expect(currentPeriod(event, new Date("2026-12-31T17:00:00Z"))).toEqual({ open: true, pricingType: 2 });
  });
  it("1 ms sebelum tutup masih buka, tepat di batas tutup", () => {
    expect(currentPeriod(event, new Date("2027-01-15T16:59:59.999Z"))).toEqual({ open: true, pricingType: 2 });
    expect(currentPeriod(event, new Date("2027-01-15T17:00:00Z"))).toEqual({ open: false, reason: "CLOSED" });
  });
  it("sebelum dibuka ditolak", () => {
    expect(currentPeriod(event, new Date("2026-11-30T23:59:59Z"))).toEqual({ open: false, reason: "NOT_OPEN" });
  });
});

describe("tabel upgrade kategori (6 skenario)", () => {
  const K = "kumite", A = "kata", B = "kickboxing";
  const cases: [string[], string[], 1 | 2, number, number, number][] = [
    [[K], [K, A], 1, 300000, 500000, 200000],
    [[K], [K, A, B], 1, 300000, 600000, 300000],
    [[K, A], [K, A, B], 1, 500000, 600000, 100000],
    [[K], [K, A], 2, 300000, 600000, 300000],
    [[K], [K, A, B], 2, 300000, 750000, 450000],
    [[K, A], [K, A, B], 2, 500000, 750000, 250000],
  ];
  it.each(cases)("%j -> %j periode %i", (oldIds, newIds, period, oldFee, newFee, diff) => {
    const type = decidePricingType(oldIds, 1, newIds, period);
    expect(price(1, oldIds.length)).toBe(oldFee);
    expect(price(type, newIds.length)).toBe(newFee);
    expect(newFee - oldFee).toBe(diff);
  });
  it("tanpa perubahan disiplin di Normal mempertahankan Early Bird", () => {
    expect(decidePricingType([K, A], 1, [K, A], 2)).toBe(1);
  });
  it("pengurangan mempertahankan tier (proposed)", () => {
    expect(decidePricingType([K, A], 1, [K], 2)).toBe(1);
  });
  it("penggantian dihitung sebagai penambahan (proposed)", () => {
    expect(decidePricingType([K], 1, [A], 2)).toBe(2);
  });
});

describe("usia dan kelas", () => {
  it("usia dihitung pada tanggal acuan tanpa geser zona waktu", () => {
    expect(ageOn("2011-12-31", "2026-12-31")).toBe(15);
    expect(ageOn("2012-01-01", "2026-12-31")).toBe(14);
  });
  it("tanggal tidak valid ditolak", () => {
    expect(isValidDateString("2026-02-30")).toBe(false);
    expect(isValidDateString("2026-02-28")).toBe(true);
  });
  it("total 46 kelas: 24 Kumite + 3 Kata + 19 Kickboxing", () => {
    expect([KUMITE.length, KATA.length, KICKBOXING.length]).toEqual([24, 3, 19]);
  });
  it("Kickboxing 15+ kecuali kelas anak KB0 (-15 tahun); Kumite & Kata mulai 6", () => {
    const kb0 = KICKBOXING.find((r) => r[0] === "KB0")!;
    expect([kb0[3], kb0[4]]).toEqual([0, 15]);
    expect(Math.min(...KICKBOXING.filter((r) => r[0] !== "KB0").map((r) => r[3]))).toBe(15);
    expect(Math.min(...KUMITE.map((r) => r[3]))).toBe(6);
    expect(Math.min(...KATA.map((r) => r[3]))).toBe(6);
  });
  it("batas berat bawah eksklusif/atas inklusif tersusun berurutan", () => {
    const c6 = KUMITE.find((r) => r[0] === "6")!; // -45 di grup 10–12
    expect([c6[5], c6[6]]).toEqual([35, 45]);
    const c7 = KUMITE.find((r) => r[0] === "7")!;
    expect([c7[5], c7[6]]).toEqual([45, null]);
  });
  it("filter usia/gender untuk seluruh 46 kelas", () => {
    for (const [, , gender, minAge, maxAge] of [...KUMITE, ...KATA, ...KICKBOXING]) {
      const rule = { gender, min_age: minAge, max_age: maxAge, is_active: true };
      const g = gender === 0 ? 1 : gender;
      expect(isClassEligible(rule, minAge, g)).toBe(true);
      expect(isClassEligible(rule, minAge - 1, g)).toBe(false);
      if (maxAge !== null) expect(isClassEligible(rule, maxAge + 1, g)).toBe(false);
      if (gender !== 0) expect(isClassEligible(rule, minAge, gender === 1 ? 2 : 1)).toBe(false);
    }
  });
});

describe("file dan environment", () => {
  it("deteksi signature file", () => {
    expect(detectReceiptMime(Buffer.from("%PDF-1.7"))).toBe("application/pdf");
    expect(detectReceiptMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(detectReceiptMime(Buffer.from("<html>"))).toBeNull();
  });
  it("nama bukti: bukti_transfer_NamaDojo_YYYY-MM-DD_HHmm dalam WIB", () => {
    // 17:30 UTC = 00:30 WIB keesokan harinya: tanggal harus ikut WIB.
    expect(receiptFileName("Lion Surabaya", new Date("2026-12-15T17:30:00Z"), "image/png"))
      .toBe("bukti_transfer_Lion_Surabaya_2026-12-16_0030.png");
    expect(receiptFileName("  Dojo / Bekasi: Ré* ", new Date("2026-12-16T07:05:00Z"), "application/pdf"))
      .toBe("bukti_transfer_Dojo_Bekasi_Re_2026-12-16_1405.pdf");
    expect(receiptFileName("***", new Date("2026-12-16T07:05:00Z"), "image/jpeg"))
      .toBe("bukti_transfer_Dojo_2026-12-16_1405.jpg");
  });
  const base = { DATABASE_URL: "postgres://x", REDIS_URL: "redis://x", APP_ORIGINS: "https://www.budokarate.or.id" };
  it("production menolak chaos mode", () => {
    expect(() => loadEnv({ ...base, APP_ENV: "production", CHAOS_ENABLED: "true" })).toThrow(/CHAOS/);
  });
  it("staging/production wajib origin HTTPS dan cookie Secure", () => {
    expect(() => loadEnv({ ...base, APP_ENV: "staging", APP_ORIGINS: "http://x" })).toThrow(/HTTPS/);
    expect(loadEnv({ ...base, APP_ENV: "production" }).COOKIE_SECURE).toBe(true);
  });
  it("TZ selain UTC ditolak", () => {
    expect(() => loadEnv({ ...base, TZ: "Asia/Jakarta" })).toThrow(/UTC/);
  });
  it("TRUST_PROXY: default 127.0.0.1 di production, bisa diganti, lokal tidak percaya proxy", () => {
    expect(loadEnv({ ...base, APP_ENV: "production" }).TRUST_PROXY).toBe("127.0.0.1");
    expect(loadEnv({ ...base, APP_ENV: "production", TRUST_PROXY: "10.42.0.0/16,127.0.0.1" }).TRUST_PROXY)
      .toBe("10.42.0.0/16,127.0.0.1");
    expect(loadEnv({ ...base, APP_ENV: "local" }).TRUST_PROXY).toBe(false);
  });
  it("kunci Turnstile wajib berpasangan", () => {
    expect(() => loadEnv({ ...base, TURNSTILE_SITE_KEY: "site" })).toThrow(/berpasangan/);
    expect(loadEnv({ ...base }).TURNSTILE_SITE_KEY).toBeUndefined();
  });
});
