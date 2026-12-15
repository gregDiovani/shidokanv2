import { summarizeStats } from "../../src/modules/public/stats";

const at = new Date("2026-12-15T06:00:00Z");
const disc = [{ code: "KT", name: "Kata", athletes: 3 }];
const dojos = (n: number, each: number) =>
  Array.from({ length: n }, (_, i) => ({ name: `Dojo ${i + 1}`, city: i === 0 ? "-" : "Surabaya", athletes: each }));

describe("ringkasan peserta publik (ambang 5 dojo atau 30 atlet)", () => {
  it("di bawah kedua ambang: tersembunyi dan tanpa angka sama sekali", () => {
    const s = summarizeStats(dojos(4, 7), disc, at); // 4 dojo, 28 atlet
    expect(s).toEqual({ visible: false, updated_at: at });
  });

  it("tampil bila 5 dojo walau atlet < 30", () => {
    const s = summarizeStats(dojos(5, 1), disc, at);
    expect(s.visible).toBe(true);
    if (s.visible) expect([s.dojo_count, s.athlete_count]).toEqual([5, 5]);
  });

  it("tampil bila 30 atlet walau dojo < 5", () => {
    const s = summarizeStats(dojos(2, 15), disc, at);
    expect(s.visible).toBe(true);
    if (s.visible) expect([s.dojo_count, s.athlete_count]).toEqual([2, 30]);
  });

  it("dojo tanpa atlet tidak dihitung; kota '-' dikosongkan", () => {
    const s = summarizeStats([...dojos(5, 1), { name: "Kosong", city: "Malang", athletes: 0 }], disc, at);
    expect(s.visible).toBe(true);
    if (s.visible) {
      expect(s.dojo_count).toBe(5);
      expect(s.dojos.map((d) => d.name)).not.toContain("Kosong");
      expect(s.dojos[0].city).toBeNull();
    }
  });
});
