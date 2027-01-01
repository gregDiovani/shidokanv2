import { randomUUID } from "node:crypto";
import ExcelJS from "exceljs";
import { makeAccessCode } from "../../lib/access-code";
import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../../types";
import { withTransaction } from "../../config/db";
import { AppError, badRequest, conflict, forbidden, notFound } from "../../lib/errors";
import { ADMIN_ROLE, sanitizeFileName } from "../../lib/domain";

const HANDBOOK_MAX_BYTES = 20 * 1024 * 1024; // 20 MiB
import { authenticate } from "../auth/auth.guard";
import { receiptQuery, sendReceipt } from "../dojo/payment.service";
import { contactBodySchema, updateDojoContact } from "../dojo/contact";
import { loadRoster } from "../dojo/roster.repository";
import { buildEventReport } from "./report";

const uuid = { type: "string", format: "uuid" } as const;
const idParam = { type: "object", required: ["id"], properties: { id: uuid } } as const;
const ts = { type: "string", format: "date-time" } as const;

// Format NAMADOJO-EVENT-XXXX (lib/access-code); disimpan plaintext (tradeoff yang disepakati), tidak pernah di-log.

export default async function adminRoutes(app: FastifyInstance, opts: { deps: AppDeps }) {
  const { deps } = opts;
  app.addHook("preHandler", authenticate(deps, "ADMIN"));
  // Dijalankan setelah hook di atas, jadi req.auth sudah tervalidasi.
  const superadmin = async (req: any) => {
    if (req.auth?.role !== "ADMIN" || req.auth.admin_role < ADMIN_ROLE.SUPERADMIN) throw forbidden();
  };

  /** Master harga & deadline dikunci begitu pendaftaran dibuka. */
  async function assertBeforeOpening(client: any, eventId: string) {
    const { rows } = await client.query(`SELECT registration_start FROM events WHERE id = $1 FOR UPDATE`, [eventId]);
    if (!rows[0]) throw notFound("Event tidak ditemukan");
    const now = await deps.clock.now(client);
    if (now.getTime() >= new Date(rows[0].registration_start).getTime()) {
      throw new AppError(409, "MASTER_LOCKED", "Master harga/deadline terkunci setelah pendaftaran dibuka");
    }
  }

  app.get("/events/:id/dojos", {
    schema: {
      params: idParam,
      querystring: {
        type: "object",
        additionalProperties: false,
        properties: {
          dojo_id: uuid, category_id: uuid, class_id: uuid,
          has_receipts: { type: "string", enum: ["true", "false"] },
        },
      },
    },
  }, async (req) => {
    const { id } = req.params as { id: string };
    const q = req.query as { dojo_id?: string; category_id?: string; class_id?: string; has_receipts?: string };
    const { rows } = await deps.pool.query(
      `SELECT dr.id AS dojo_registration_id, d.id AS dojo_id, d.dojo_code, d.name, d.city, d.coach_name, d.phone, d.email,
              dr.access_enabled, dr.declarations_accepted_at,
              (SELECT count(*) FROM athletes a WHERE a.dojo_registration_id = dr.id)::int AS athletes,
              (SELECT count(*) FROM athlete_categories ac JOIN athletes a ON a.id = ac.athlete_id
                WHERE a.dojo_registration_id = dr.id)::int AS disciplines,
              (SELECT coalesce(sum(p.price),0) FROM athletes a JOIN event_pricing_packages p ON p.id = a.pricing_package_id
                WHERE a.dojo_registration_id = dr.id)::bigint AS registration_fee,
              (SELECT count(*) FROM payments pm WHERE pm.dojo_registration_id = dr.id AND pm.deleted_at IS NULL)::int AS receipts
         FROM dojo_registrations dr JOIN dojos d ON d.id = dr.dojo_id
        WHERE dr.event_id = $1
          AND ($2::uuid IS NULL OR d.id = $2)
          AND ($3::uuid IS NULL OR EXISTS (SELECT 1 FROM athlete_categories ac JOIN athletes a ON a.id = ac.athlete_id
                WHERE a.dojo_registration_id = dr.id AND ac.event_category_id = $3))
          AND ($4::uuid IS NULL OR EXISTS (SELECT 1 FROM athlete_categories ac JOIN athletes a ON a.id = ac.athlete_id
                WHERE a.dojo_registration_id = dr.id AND ac.event_class_id = $4))
          AND ($5::boolean IS NULL OR EXISTS (SELECT 1 FROM payments pm WHERE pm.dojo_registration_id = dr.id AND pm.deleted_at IS NULL) = $5)
        ORDER BY d.name`,
      [id, q.dojo_id ?? null, q.category_id ?? null, q.class_id ?? null,
        q.has_receipts === undefined ? null : q.has_receipts === "true"],
    );
    return { dojos: rows };
  });

  app.get("/dojo-registrations/:id", { schema: { params: idParam } }, async (req) => {
    const { id } = req.params as { id: string };
    const roster = await loadRoster(deps.pool, id, await deps.clock.now());
    if (!roster) throw notFound();
    return roster;
  });

  app.get("/payments/:id/content", { schema: { params: idParam, querystring: receiptQuery } }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { rows } = await deps.pool.query(
      `SELECT d.name AS dojo_name, p.created_at, p.mime_type, p.file_data
         FROM payments p
         JOIN dojo_registrations dr ON dr.id = p.dojo_registration_id
         JOIN dojos d ON d.id = dr.dojo_id
        WHERE p.id = $1`,
      [id],
    );
    if (!rows[0]) throw notFound();
    return sendReceipt(reply, rows[0], (req.query as { inline?: string }).inline === "1");
  });

  // Koreksi manual paket setelah panitia cek tanggal transfer; tidak terikat deadline coach.
  app.patch("/athletes/:id/pricing", {
    schema: {
      params: idParam,
      body: {
        type: "object", required: ["pricing_package_id", "version"], additionalProperties: false,
        properties: { pricing_package_id: uuid, version: { type: "integer", minimum: 1 } },
      },
    },
  }, async (req) => {
    const { id } = req.params as { id: string };
    const body = req.body as { pricing_package_id: string; version: number };
    return withTransaction(deps.pool, async (client) => {
      const athleteResult = await client.query(
        `SELECT a.id, a.event_id, a.dojo_registration_id, a.version,
                (SELECT count(*) FROM athlete_categories ac WHERE ac.athlete_id = a.id)::int AS category_count
           FROM athletes a WHERE a.id = $1`,
        [id],
      );
      const athlete = athleteResult.rows[0];
      if (!athlete) throw notFound("Atlet tidak ditemukan");
      await client.query(`SELECT id FROM events WHERE id = $1 FOR SHARE`, [athlete.event_id]);
      await client.query(`SELECT id FROM dojo_registrations WHERE id = $1 FOR UPDATE`, [athlete.dojo_registration_id]);
      const locked = await client.query(`SELECT version FROM athletes WHERE id = $1 FOR UPDATE`, [id]);
      if (locked.rows[0].version !== body.version) throw conflict("STALE_VERSION", "Data atlet sudah berubah");
      const packageResult = await client.query(
        `SELECT id, category_count FROM event_pricing_packages WHERE id = $1 AND event_id = $2`,
        [body.pricing_package_id, athlete.event_id],
      );
      const pricingPackage = packageResult.rows[0];
      if (!pricingPackage) throw badRequest("INVALID_PACKAGE", "Paket bukan milik event ini");
      if (pricingPackage.category_count !== athlete.category_count) {
        throw badRequest("PACKAGE_COUNT_MISMATCH", "Jumlah kategori paket harus sama dengan disiplin atlet");
      }
      const { rows } = await client.query(
        `UPDATE athletes SET pricing_package_id = $2, version = version + 1 WHERE id = $1
         RETURNING id, pricing_package_id, version, updated_at`,
        [id, body.pricing_package_id],
      );
      return rows[0];
    });
  });

  // Penyesuaian kelas setelah timbang resmi; disiplin & paket tidak berubah.
  app.patch("/athlete-categories/:id/class", {
    schema: {
      params: idParam,
      body: {
        type: "object", required: ["event_class_id", "athlete_version"], additionalProperties: false,
        properties: { event_class_id: uuid, athlete_version: { type: "integer", minimum: 1 } },
      },
    },
  }, async (req) => {
    const { id } = req.params as { id: string };
    const body = req.body as { event_class_id: string; athlete_version: number };
    return withTransaction(deps.pool, async (client) => {
      const entryResult = await client.query(
        `SELECT ac.athlete_id, ac.event_category_id, a.event_id, a.dojo_registration_id
           FROM athlete_categories ac JOIN athletes a ON a.id = ac.athlete_id WHERE ac.id = $1`,
        [id],
      );
      const entry = entryResult.rows[0];
      if (!entry) throw notFound();
      await client.query(`SELECT id FROM events WHERE id = $1 FOR SHARE`, [entry.event_id]);
      await client.query(`SELECT id FROM dojo_registrations WHERE id = $1 FOR UPDATE`, [entry.dojo_registration_id]);
      const locked = await client.query(`SELECT version FROM athletes WHERE id = $1 FOR UPDATE`, [entry.athlete_id]);
      if (locked.rows[0].version !== body.athlete_version) throw conflict("STALE_VERSION", "Data atlet sudah berubah");
      const classResult = await client.query(
        `SELECT id FROM event_classes WHERE id = $1 AND event_category_id = $2 AND is_active`,
        [body.event_class_id, entry.event_category_id],
      );
      if (!classResult.rows[0]) throw badRequest("INVALID_CLASS", "Kelas harus dari disiplin yang sama");
      await client.query(`UPDATE athlete_categories SET event_class_id = $2 WHERE id = $1`, [id, body.event_class_id]);
      const { rows } = await client.query(
        `UPDATE athletes SET version = version + 1 WHERE id = $1 RETURNING id, version`,
        [entry.athlete_id],
      );
      return { athlete_category_id: id, event_class_id: body.event_class_id, athlete: rows[0] };
    });
  });

  app.get("/events/:id/report.xlsx", {
    schema: {
      params: idParam,
      querystring: {
        type: "object", additionalProperties: false,
        properties: { dojo_registration_id: uuid },
      },
    },
  }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { dojo_registration_id: only } = req.query as { dojo_registration_id?: string };
    const eventResult = await deps.pool.query(`SELECT slug FROM events WHERE id = $1`, [id]);
    const event = eventResult.rows[0];
    if (!event) throw notFound();
    let suffix = "pendaftaran";
    if (only) {
      // Excel satu dojo (dari halaman detail dojo). Dojo harus milik event ini.
      const dojoRegResult = await deps.pool.query(
        `SELECT d.dojo_code FROM dojo_registrations dr JOIN dojos d ON d.id = dr.dojo_id
          WHERE dr.id = $1 AND dr.event_id = $2`,
        [only, id],
      );
      const dojoReg = dojoRegResult.rows[0];
      if (!dojoReg) throw notFound("Dojo tidak terdaftar di event ini");
      // Kode dojo dipakai di nama file: cukup huruf, angka, dan strip.
      suffix = String(dojoReg.dojo_code).replace(/[^A-Za-z0-9-]+/g, "-");
    }
    const buf = await buildEventReport(deps.pool, id, { dojoRegistrationId: only });
    return reply
      .header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .header("Content-Disposition", `attachment; filename="${event.slug}-${suffix}.xlsx"`)
      .send(buf);
  });

  app.get("/events/:id/access-codes.xlsx", {
    preHandler: superadmin,
    schema: { params: idParam },
  }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const event = await deps.pool.query(`SELECT id FROM events WHERE id = $1`, [id]);
    if (!event.rows[0]) throw notFound("Event tidak ditemukan");

    const { rows } = await deps.pool.query(
      `SELECT d.dojo_code, d.name, d.city, dr.access_code
         FROM dojo_registrations dr JOIN dojos d ON d.id = dr.dojo_id
        WHERE dr.event_id = $1 AND dr.access_enabled AND d.is_active
        ORDER BY d.name, d.dojo_code`,
      [id],
    );
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Kode Akses Dojo");
    sheet.columns = [
      { header: "Kode Dojo", key: "dojo_code", width: 32 },
      { header: "Nama Dojo", key: "name", width: 36 },
      { header: "Kota", key: "city", width: 24 },
      { header: "Kode Akses", key: "access_code", width: 32 },
    ];
    sheet.getRow(1).font = { bold: true };
    sheet.addRows(rows);
    const buffer = Buffer.from(await workbook.xlsx.writeBuffer());
    return reply
      .header("Cache-Control", "private, no-store")
      .header("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet")
      .header("Content-Disposition", 'attachment; filename="kode-akses-dojo.xlsx"')
      .send(buffer);
  });

  // ===== Master data (superadmin) =====

  app.post("/dojos", {
    preHandler: superadmin,
    schema: {
      body: {
        type: "object", required: ["name", "city"], additionalProperties: false,
        properties: {
          dojo_code: { type: "string", pattern: "\\S", maxLength: 30 },
          name: { type: "string", pattern: "\\S", maxLength: 150 },
          city: { type: "string", pattern: "\\S", maxLength: 100 },
          coach_name: { type: "string", maxLength: 150 },
          phone: { type: "string", maxLength: 30 },
        },
      },
    },
  }, async (req, reply) => {
    const b = req.body as { dojo_code?: string; name: string; city: string; coach_name?: string; phone?: string };
    const id = randomUUID();
    const dojoCode = b.dojo_code?.trim() ?? `D-${id.replace(/-/g, "").slice(0, 28).toUpperCase()}`;
    const { rows } = await deps.pool.query(
      `INSERT INTO dojos (id, dojo_code, name, city, coach_name, phone) VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING id, dojo_code, name, city, coach_name, phone, email, is_active`,
      [id, dojoCode, b.name.trim(), b.city.trim(), b.coach_name?.trim() ?? "", b.phone?.trim() ?? ""],
    );
    return reply.code(201).send(rows[0]);
  });

  // Panitia memperbarui kontak dojo (nama, WhatsApp, email, kota). Tidak menyentuh kode akses/status.
  app.patch("/dojos/:id", { schema: { params: idParam, body: contactBodySchema } }, async (req) => {
    const { id } = req.params as { id: string };
    return updateDojoContact(deps.pool, id, req.body as any);
  });

  // Unggah/ganti Technical Handbook (PDF) untuk sebuah event. Panitia.
  app.post("/events/:id/handbook", { schema: { params: idParam } }, async (req, reply) => {
    if (!req.isMultipart()) throw badRequest("MULTIPART_REQUIRED", "Gunakan multipart/form-data");
    const { id } = req.params as { id: string };
    let file: { name?: string; data: Buffer } | undefined;
    for await (const part of req.parts({ limits: { fileSize: HANDBOOK_MAX_BYTES, files: 1, fields: 0 } })) {
      if (part.type === "file") {
        const data = await part.toBuffer();
        if (part.file.truncated) throw new AppError(413, "FILE_TOO_LARGE", "Ukuran file melebihi batas (maks. 20 MB)");
        file = { name: part.filename, data };
      }
    }
    if (!file || file.data.length === 0) throw badRequest("FILE_REQUIRED", "File PDF wajib diisi");
    if (!(file.data.length >= 5 && file.data.subarray(0, 5).toString("latin1") === "%PDF-")) {
      throw new AppError(415, "UNSUPPORTED_FILE", "Hanya file PDF");
    }
    const eventResult = await deps.pool.query(`SELECT 1 FROM events WHERE id = $1 AND is_active`, [id]);
    if (!eventResult.rowCount) throw notFound("Event tidak ditemukan");
    const fileName = sanitizeFileName(file.name, "application/pdf");
    const { rows } = await deps.pool.query(
      `INSERT INTO event_documents (id, event_id, kind, file_name, mime_type, file_data)
       VALUES ($1,$2,'handbook',$3,'application/pdf',$4)
       ON CONFLICT (event_id, kind)
         DO UPDATE SET file_name = EXCLUDED.file_name, file_data = EXCLUDED.file_data, updated_at = NOW()
       RETURNING file_name, updated_at`,
      [randomUUID(), id, fileName, file.data],
    );
    return reply.code(201).send(rows[0]);
  });

  app.delete("/events/:id/handbook", { schema: { params: idParam } }, async (req) => {
    const { id } = req.params as { id: string };
    const { rowCount } = await deps.pool.query(`DELETE FROM event_documents WHERE event_id = $1 AND kind = 'handbook'`, [id]);
    if (!rowCount) throw notFound("Technical Handbook belum tersedia");
    return { success: true };
  });

  // Kode akses hanya dikembalikan sekali di respons ini (dan saat reset).
  app.post("/events/:id/dojo-registrations", {
    preHandler: superadmin,
    schema: {
      params: idParam,
      body: { type: "object", required: ["dojo_id"], additionalProperties: false, properties: { dojo_id: uuid } },
    },
  }, async (req, reply) => {
    const { id } = req.params as { id: string };
    const { dojo_id } = req.body as { dojo_id: string };
    const meta = await deps.pool.query(
      `SELECT d.dojo_code, d.name, e.slug FROM dojos d, events e WHERE d.id = $1 AND e.id = $2`,
      [dojo_id, id],
    );
    if (!meta.rows[0]) throw notFound();
    const code = makeAccessCode(meta.rows[0].dojo_code, meta.rows[0].name, meta.rows[0].slug);
    const { rows } = await deps.pool.query(
      `INSERT INTO dojo_registrations (id, event_id, dojo_id, access_code) VALUES ($1,$2,$3,$4)
       RETURNING id, event_id, dojo_id, access_enabled`,
      [randomUUID(), id, dojo_id, code],
    );
    return reply.code(201).send({ ...rows[0], access_code: code });
  });

  // Reset darurat: kode baru + credential_version naik -> semua sesi lama gugur.
  app.post("/dojo-registrations/:id/reset-code", { preHandler: superadmin, schema: { params: idParam } }, async (req) => {
    const { id } = req.params as { id: string };
    const meta = await deps.pool.query(
      `SELECT d.dojo_code, d.name, e.slug FROM dojo_registrations dr
         JOIN dojos d ON d.id = dr.dojo_id JOIN events e ON e.id = dr.event_id WHERE dr.id = $1`,
      [id],
    );
    if (!meta.rows[0]) throw notFound();
    const code = makeAccessCode(meta.rows[0].dojo_code, meta.rows[0].name, meta.rows[0].slug);
    const { rows } = await deps.pool.query(
      `UPDATE dojo_registrations SET access_code = $2, credential_version = credential_version + 1
        WHERE id = $1 RETURNING id, credential_version`,
      [id, code],
    );
    if (!rows[0]) throw notFound();
    return { ...rows[0], access_code: code };
  });

  app.patch("/dojo-registrations/:id/access", {
    preHandler: superadmin,
    schema: {
      params: idParam,
      body: { type: "object", required: ["access_enabled"], additionalProperties: false, properties: { access_enabled: { type: "boolean" } } },
    },
  }, async (req) => {
    const { id } = req.params as { id: string };
    const { access_enabled } = req.body as { access_enabled: boolean };
    const { rows } = await deps.pool.query(
      `UPDATE dojo_registrations SET access_enabled = $2, credential_version = credential_version + 1
        WHERE id = $1 RETURNING id, access_enabled, credential_version`,
      [id, access_enabled],
    );
    if (!rows[0]) throw notFound();
    return rows[0];
  });

  app.patch("/pricing-packages/:id", {
    preHandler: superadmin,
    schema: {
      params: idParam,
      body: {
        type: "object", additionalProperties: false, minProperties: 1,
        properties: { price: { type: "integer", minimum: 0 }, includes_tshirt: { type: "boolean" } },
      },
    },
  }, async (req) => {
    const { id } = req.params as { id: string };
    const body = req.body as { price?: number; includes_tshirt?: boolean };
    return withTransaction(deps.pool, async (client) => {
      const pricingPackage = (await client.query(`SELECT event_id FROM event_pricing_packages WHERE id = $1`, [id])).rows[0];
      if (!pricingPackage) throw notFound();
      await assertBeforeOpening(client, pricingPackage.event_id);
      const { rows } = await client.query(
        `UPDATE event_pricing_packages SET price = coalesce($2, price), includes_tshirt = coalesce($3, includes_tshirt)
          WHERE id = $1 RETURNING id, pricing_type, category_count, price, includes_tshirt`,
        [id, body.price ?? null, body.includes_tshirt ?? null],
      );
      return rows[0];
    });
  });

  app.patch("/events/:id", {
    preHandler: superadmin,
    schema: {
      params: idParam,
      body: {
        type: "object", additionalProperties: false, minProperties: 1,
        properties: {
          name: { type: "string", minLength: 1, maxLength: 150 },
          payment_instructions: { type: "string", minLength: 1, maxLength: 5000 },
          is_active: { type: "boolean" },
          registration_start: ts, registration_end: ts, early_bird_end: ts,
        },
      },
    },
  }, async (req) => {
    const { id } = req.params as { id: string };
    const body = req.body as Record<string, any>;
    return withTransaction(deps.pool, async (client) => {
      const touchesDeadlines = ["registration_start", "registration_end", "early_bird_end"].some((field) => field in body);
      if (touchesDeadlines) await assertBeforeOpening(client, id);
      const { rows } = await client.query(
        `UPDATE events SET name = coalesce($2, name), payment_instructions = coalesce($3, payment_instructions),
                is_active = coalesce($4, is_active), registration_start = coalesce($5, registration_start),
                registration_end = coalesce($6, registration_end), early_bird_end = coalesce($7, early_bird_end)
          WHERE id = $1
          RETURNING id, name, slug, registration_start, registration_end, early_bird_end, payment_instructions, is_active`,
        [id, body.name ?? null, body.payment_instructions ?? null, body.is_active ?? null,
          body.registration_start ?? null, body.registration_end ?? null, body.early_bird_end ?? null],
      );
      if (!rows[0]) throw notFound();
      return rows[0];
    });
  });

  app.patch("/event-classes/:id", {
    preHandler: superadmin,
    schema: {
      params: idParam,
      body: {
        type: "object", additionalProperties: false, minProperties: 1,
        properties: {
          name: { type: "string", minLength: 1, maxLength: 100 },
          min_weight: { type: ["number", "null"], exclusiveMinimum: 0 },
          max_weight: { type: ["number", "null"], exclusiveMinimum: 0 },
          is_active: { type: "boolean" },
        },
      },
    },
  }, async (req) => {
    const { id } = req.params as { id: string };
    const body = req.body as Record<string, any>;
    return withTransaction(deps.pool, async (client) => {
      const classResult = await client.query(
        `SELECT c.event_id FROM event_classes k JOIN event_categories c ON c.id = k.event_category_id WHERE k.id = $1`,
        [id],
      );
      const eventClass = classResult.rows[0];
      if (!eventClass) throw notFound();
      await assertBeforeOpening(client, eventClass.event_id);
      const { rows } = await client.query(
        `UPDATE event_classes SET name = coalesce($2, name),
                min_weight = CASE WHEN $3::boolean THEN $4::numeric ELSE min_weight END,
                max_weight = CASE WHEN $5::boolean THEN $6::numeric ELSE max_weight END,
                is_active = coalesce($7, is_active)
          WHERE id = $1 RETURNING id, code, name, min_weight, max_weight, is_active`,
        [id, body.name ?? null, "min_weight" in body, body.min_weight ?? null, "max_weight" in body, body.max_weight ?? null, body.is_active ?? null],
      );
      return rows[0];
    });
  });
}
