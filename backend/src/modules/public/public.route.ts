import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../../types";
import { notFound } from "../../lib/errors";
import { currentPeriod } from "../../lib/domain";
import { summarizeStats, type DisciplineCount, type DojoCount, type EventStats } from "./stats";

export default async function publicRoutes(app: FastifyInstance, opts: { deps: AppDeps }) {
  const { deps } = opts;

  app.get("/:slug", {
    schema: { params: { type: "object", required: ["slug"], properties: { slug: { type: "string", maxLength: 150 } } } },
  }, async (req) => {
    const { slug } = req.params as { slug: string };
    const eventResult = await deps.pool.query(
      `SELECT id, name, slug, event_date, registration_start, registration_end, early_bird_end,
              age_reference_date, payment_instructions
         FROM events WHERE slug = $1 AND is_active`,
      [slug],
    );
    const event = eventResult.rows[0];
    if (!event) throw notFound("Event tidak ditemukan");

    const [cats, classes, packages, dojos, handbook] = await Promise.all([
      deps.pool.query(`SELECT id, code, name FROM event_categories WHERE event_id = $1 AND is_active ORDER BY code`, [event.id]),
      deps.pool.query(
        `SELECT k.id, k.event_category_id, k.code, k.name, k.gender, k.min_age, k.max_age, k.min_weight, k.max_weight
           FROM event_classes k JOIN event_categories c ON c.id = k.event_category_id
          WHERE c.event_id = $1 AND k.is_active AND c.is_active
          -- Urutan nomor alami (KB0, KB1, KB2, ... KB18; 1..24), bukan urutan teks (KB1, KB10, KB11, ...).
          ORDER BY regexp_replace(k.code, '[0-9]+$', ''),
                   NULLIF(substring(k.code FROM '[0-9]+$'), '')::int NULLS LAST,
                   k.code`,
        [event.id],
      ),
      deps.pool.query(
        `SELECT id, pricing_type, category_count, price, includes_tshirt FROM event_pricing_packages
          WHERE event_id = $1 ORDER BY pricing_type, category_count`,
        [event.id],
      ),
      // Hanya nama/ID dojo yang boleh dilihat publik; kode akses tidak pernah diambil.
      deps.pool.query(
        `SELECT d.id, d.name, d.city FROM dojo_registrations dr JOIN dojos d ON d.id = dr.dojo_id
          WHERE dr.event_id = $1 AND dr.access_enabled AND d.is_active ORDER BY d.name`,
        [event.id],
      ),
      // Tidak mengambil BYTEA di query daftar; cukup tahu ada/tidaknya + waktu update.
      deps.pool.query(
        `SELECT updated_at FROM event_documents WHERE event_id = $1 AND kind = 'handbook'`,
        [event.id],
      ),
    ]);
    const now = await deps.clock.now();
    return {
      ...event,
      server_time: now,
      period: currentPeriod(event, now),
      categories: cats.rows.map((c) => ({ ...c, classes: classes.rows.filter((k) => k.event_category_id === c.id) })),
      packages: packages.rows,
      dojos: dojos.rows,
      handbook: handbook.rows[0] ? { updated_at: handbook.rows[0].updated_at } : null,
    };
  });

  // Ringkasan peserta terdaftar (jumlah dojo, atlet, per disiplin, per dojo). Publik, tanpa nama atlet.
  // Di-cache 60 detik per instance supaya halaman beranda yang ramai tidak menghitung ulang di database
  // setiap kunjungan. Cache per instance aplikasi (bukan global) supaya tiap test mendapat data segar.
  const statsCache = new Map<string, { at: number; body: EventStats }>();
  const STATS_TTL_MS = 60_000;
  app.get("/:slug/stats", {
    schema: { params: { type: "object", required: ["slug"], properties: { slug: { type: "string", maxLength: 150 } } } },
  }, async (req, reply) => {
    const { slug } = req.params as { slug: string };
    reply.header("Cache-Control", "public, max-age=60");
    const hit = statsCache.get(slug);
    if (hit && Date.now() - hit.at < STATS_TTL_MS) return hit.body;

    const eventResult = await deps.pool.query(`SELECT id FROM events WHERE slug = $1 AND is_active`, [slug]);
    const eventId = eventResult.rows[0]?.id;
    // Event tidak ada tidak di-cache, jadi slug acak tidak bisa memenuhi memori.
    if (!eventId) throw notFound("Event tidak ditemukan");

    const [dojos, disciplines] = await Promise.all([
      deps.pool.query<DojoCount>(
        `SELECT d.name, d.city, count(a.id)::int AS athletes
           FROM athletes a
           JOIN dojo_registrations dr ON dr.id = a.dojo_registration_id
           JOIN dojos d ON d.id = dr.dojo_id
          WHERE a.event_id = $1
          GROUP BY d.id, d.name, d.city
          ORDER BY athletes DESC, d.name`,
        [eventId],
      ),
      // Satu atlet bisa ikut beberapa disiplin, jadi total per disiplin bisa melebihi jumlah atlet.
      deps.pool.query<DisciplineCount>(
        `SELECT c.code, c.name, count(DISTINCT ac.athlete_id)::int AS athletes
           FROM event_categories c
           LEFT JOIN athlete_categories ac ON ac.event_category_id = c.id
          WHERE c.event_id = $1 AND c.is_active
          GROUP BY c.id, c.code, c.name
          ORDER BY c.code`,
        [eventId],
      ),
    ]);
    const body = summarizeStats(dojos.rows, disciplines.rows, await deps.clock.now());
    statsCache.set(slug, { at: Date.now(), body });
    return body;
  });

  // Unduh/preview Technical Handbook (PDF) event. Publik.
  app.get("/:slug/handbook", {
    schema: { params: { type: "object", required: ["slug"], properties: { slug: { type: "string", maxLength: 150 } } } },
  }, async (req, reply) => {
    const { slug } = req.params as { slug: string };
    // Cek versi dulu tanpa mengambil isi file (PDF bisa beberapa MB).
    const meta = await deps.pool.query(
      `SELECT d.id, d.updated_at
         FROM event_documents d JOIN events e ON e.id = d.event_id
        WHERE e.slug = $1 AND e.is_active AND d.kind = 'handbook'`,
      [slug],
    );
    if (!meta.rows[0]) throw notFound("Technical Handbook belum tersedia");
    // Versi = waktu unggah terakhir; berubah setiap panitia mengganti PDF.
    const etag = `"hb-${new Date(meta.rows[0].updated_at).getTime()}"`;
    // Browser boleh menyimpan, tapi selalu menanyakan versi (304 bila sama), jadi PDF baru langsung terlihat.
    reply.header("ETag", etag).header("Cache-Control", "public, no-cache");
    const ifNoneMatch = req.headers["if-none-match"];
    if (ifNoneMatch && ifNoneMatch.split(",").map((t) => t.trim().replace(/^W\//, "")).includes(etag)) {
      return reply.code(304).send();
    }

    const { rows } = await deps.pool.query(
      `SELECT file_name, mime_type, file_data FROM event_documents WHERE id = $1`,
      [meta.rows[0].id],
    );
    if (!rows[0]) throw notFound("Technical Handbook belum tersedia");
    const asciiName = rows[0].file_name.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
    return reply
      .header("Content-Type", rows[0].mime_type)
      .header("Content-Disposition", `inline; filename="${asciiName}"; filename*=UTF-8''${encodeURIComponent(rows[0].file_name)}`)
      .header("X-Content-Type-Options", "nosniff")
      .send(rows[0].file_data);
  });
}
