import type { FastifyReply } from "fastify";
import { withTransaction } from "../../config/db";
import type { AppDeps } from "../../types";
import type { DojoSession } from "../../lib/session";
import { AppError, conflict, notFound } from "../../lib/errors";
import { currentPeriod, receiptFileName } from "../../lib/domain";

export interface ReceiptUpload { id: string; fileName: string; mime: string; data: Buffer }

/** ?inline=1 menampilkan bukti di browser alih-alih mengunduh. */
export const receiptQuery = {
  type: "object", additionalProperties: false, properties: { inline: { type: "string", enum: ["1"] } },
} as const;

/**
 * Header bukti privat: tidak di-cache, tidak dieksekusi browser. Isi file sudah dicek magic byte
 * (hanya PDF/JPEG/PNG). CSP sandbox tetap dipakai saat inline; viewer PDF Chrome tetap jalan.
 */
export function sendReceipt(
  reply: FastifyReply,
  row: { dojo_name: string; created_at: Date; mime_type: string; file_data: Buffer },
  inline = false,
) {
  const name = receiptFileName(row.dojo_name, row.created_at, row.mime_type);
  return reply
    .header("Content-Type", row.mime_type)
    .header("Content-Disposition", `${inline ? "inline" : "attachment"}; filename="${name}"; filename*=UTF-8''${encodeURIComponent(name)}`)
    .header("Content-Security-Policy", "sandbox; default-src 'none'")
    .header("X-Content-Type-Options", "nosniff")
    .send(row.file_data);
}

export class PaymentService {
  constructor(private deps: AppDeps) {}

  private async lockOpen(client: any, s: DojoSession) {
    const eventResult = await client.query(
      `SELECT registration_start, registration_end, early_bird_end FROM events WHERE id = $1 AND is_active FOR SHARE`,
      [s.event_id],
    );
    const event = eventResult.rows[0];
    if (!event) throw notFound("Event tidak ditemukan");
    const dojoRegResult = await client.query(
      `SELECT id FROM dojo_registrations WHERE id = $1 AND event_id = $2 FOR UPDATE`,
      [s.dojo_registration_id, s.event_id],
    );
    if (!dojoRegResult.rows[0]) throw notFound("Pendaftaran dojo tidak ditemukan");
    const period = currentPeriod(event, await this.deps.clock.now(client));
    if (!period.open) {
      throw new AppError(403, period.reason === "CLOSED" ? "REGISTRATION_CLOSED" : "REGISTRATION_NOT_OPEN",
        period.reason === "CLOSED" ? "Pendaftaran sudah ditutup" : "Pendaftaran belum dibuka");
    }
  }

  /** File sudah divalidasi (ukuran + signature) sebelum transaksi singkat ini dimulai. */
  async upload(s: DojoSession, file: ReceiptUpload) {
    return withTransaction(this.deps.pool, async (client) => {
      await this.lockOpen(client, s);
      // Nama dojo untuk nama tampilan bukti di respons (sama dengan yang dipakai daftar dan unduhan).
      const dojoResult = await client.query(
        `SELECT d.name FROM dojo_registrations dr JOIN dojos d ON d.id = dr.dojo_id WHERE dr.id = $1`,
        [s.dojo_registration_id],
      );
      const named = (receipt: { mime_type: string; created_at: Date }) =>
        receiptFileName(dojoResult.rows[0].name, receipt.created_at, receipt.mime_type);
      // Retry upload dengan UUID yang sama dan isi identik mengembalikan hasil lama.
      const existing = await client.query(
        `SELECT id, dojo_registration_id, file_name, mime_type, octet_length(file_data) AS size_bytes, created_at,
                file_data = $2 AS same_content
           FROM payments WHERE id = $1`,
        [file.id, file.data],
      );
      const previous = existing.rows[0];
      if (previous) {
        if (previous.dojo_registration_id !== s.dojo_registration_id || !previous.same_content) {
          throw conflict("IDEMPOTENCY_CONFLICT", "ID upload sudah dipakai untuk file lain");
        }
        return { replayed: true, receipt: { id: previous.id, file_name: named(previous), mime_type: previous.mime_type, size_bytes: previous.size_bytes, created_at: previous.created_at } };
      }
      const { rows } = await client.query(
        `INSERT INTO payments (id, dojo_registration_id, file_name, file_data, mime_type)
         VALUES ($1,$2,$3,$4,$5)
         RETURNING id, file_name, mime_type, octet_length(file_data) AS size_bytes, created_at`,
        [file.id, s.dojo_registration_id, file.fileName, file.data, file.mime],
      );
      return { replayed: false, receipt: { ...rows[0], file_name: named(rows[0]) } };
    });
  }

  async remove(s: DojoSession, id: string) {
    return withTransaction(this.deps.pool, async (client) => {
      await this.lockOpen(client, s);
      // Soft delete: file tidak pernah dibuang supaya panitia tetap punya jejak bila ada sengketa.
      // COALESCE membuat retry (klik ganda) idempoten dan tidak menggeser waktu hapus pertama.
      const { rowCount } = await client.query(
        `UPDATE payments SET deleted_at = COALESCE(deleted_at, $3), updated_at = NOW()
          WHERE id = $1 AND dojo_registration_id = $2`,
        [id, s.dojo_registration_id, await this.deps.clock.now(client)],
      );
      if (!rowCount) throw notFound("Bukti transfer tidak ditemukan");
      return { success: true };
    });
  }

  async content(s: DojoSession, id: string) {
    const { rows } = await this.deps.pool.query(
      `SELECT d.name AS dojo_name, p.created_at, p.mime_type, p.file_data
         FROM payments p
         JOIN dojo_registrations dr ON dr.id = p.dojo_registration_id
         JOIN dojos d ON d.id = dr.dojo_id
        WHERE p.id = $1 AND p.dojo_registration_id = $2 AND p.deleted_at IS NULL`,
      [id, s.dojo_registration_id],
    );
    if (!rows[0]) throw notFound("Bukti transfer tidak ditemukan");
    return rows[0];
  }
}
