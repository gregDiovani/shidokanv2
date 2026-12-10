import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../../types";
import { notFound } from "../../lib/errors";
import { currentPeriod } from "../../lib/domain";

export default async function publicRoutes(app: FastifyInstance, opts: { deps: AppDeps }) {
  const { deps } = opts;

  app.get("/:slug", {
    schema: { params: { type: "object", required: ["slug"], properties: { slug: { type: "string", maxLength: 150 } } } },
  }, async (req) => {
    const { slug } = req.params as { slug: string };
    const ev = await deps.pool.query(
      `SELECT id, name, slug, event_date, registration_start, registration_end, early_bird_end,
              age_reference_date, payment_instructions
         FROM events WHERE slug = $1 AND is_active`,
      [slug],
    );
    const event = ev.rows[0];
    if (!event) throw notFound("Event tidak ditemukan");

    const [cats, classes, packages, dojos] = await Promise.all([
      deps.pool.query(`SELECT id, code, name FROM event_categories WHERE event_id = $1 AND is_active ORDER BY code`, [event.id]),
      deps.pool.query(
        `SELECT k.id, k.event_category_id, k.code, k.name, k.gender, k.min_age, k.max_age, k.min_weight, k.max_weight
           FROM event_classes k JOIN event_categories c ON c.id = k.event_category_id
          WHERE c.event_id = $1 AND k.is_active AND c.is_active
          ORDER BY k.created_at, k.code`,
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
    ]);
    const now = await deps.clock.now();
    return {
      ...event,
      server_time: now,
      period: currentPeriod(event, now),
      categories: cats.rows.map((c) => ({ ...c, classes: classes.rows.filter((k) => k.event_category_id === c.id) })),
      packages: packages.rows,
      dojos: dojos.rows,
    };
  });
}
