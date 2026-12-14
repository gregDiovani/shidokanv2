import { dojoShortName, eventTag, makeAccessCode, normalizeAccessCode } from "../../src/lib/access-code";

describe("access code", () => {
  it("menurunkan tag event dari slug", () => {
    expect(eventTag("samurai-dream-cup-ii-2027")).toBe("SDC27");
  });

  it("memakai nama pendek resmi, lalu turunan nama untuk dojo lain", () => {
    expect(dojoShortName("D01", "Musashi")).toBe("MUSASHI");
    expect(dojoShortName("D99", "Bekasi Martial Arts")).toBe("BEKASIMART");
    expect(dojoShortName(null, "!!!")).toBe("DOJO");
  });

  it("menghasilkan format NAMA-EVENT-XXXX tanpa karakter ambigu dan muat di VARCHAR(32)", () => {
    for (let i = 0; i < 200; i++) {
      const code = makeAccessCode("D08", "Ksatria Penerbang", "samurai-dream-cup-ii-2027");
      expect(code).toMatch(/^KPENERBANG-SDC27-[ABCDEFGHJKMNPQRSTUVWXYZ2-9]{4}$/);
      expect(code.length).toBeLessThanOrEqual(32);
    }
  });

  it("normalisasi tidak membedakan huruf besar/kecil", () => {
    expect(normalizeAccessCode("  musashi-sdc27-7k4q ")).toBe("MUSASHI-SDC27-7K4Q");
  });
});
