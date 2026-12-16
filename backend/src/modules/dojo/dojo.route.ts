import type { FastifyInstance } from "fastify";
import type { AppDeps } from "../../types";
import type { DojoSession } from "../../lib/session";
import { AppError, badRequest } from "../../lib/errors";
import { detectReceiptMime, sanitizeFileName } from "../../lib/domain";
import { authenticate } from "../auth/auth.guard";
import { AthleteService } from "./athlete.service";
import { PaymentService, receiptQuery, sendReceipt } from "./payment.service";
import { contactBodySchema, updateDojoContact } from "./contact";
import { loadRoster } from "./roster.repository";
import { acceptDeclarationsSchema, createAthleteSchema, deleteAthleteSchema, idParam, quoteAthleteSchema, updateAthleteSchema } from "./dojo.schema";

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export default async function dojoRoutes(app: FastifyInstance, opts: { deps: AppDeps }) {
  const { deps } = opts;
  const athletes = new AthleteService(deps);
  const payments = new PaymentService(deps);
  const session = (req: any) => req.auth as DojoSession;

  app.addHook("preHandler", authenticate(deps, "DOJO"));

  // Baca dashboard tetap boleh setelah pendaftaran ditutup.
  app.get("/dashboard", async (req) => loadRoster(deps.pool, session(req).dojo_registration_id, await deps.clock.now()));

  // Pelatih mengubah kontak dojonya sendiri (nama instruktur, WhatsApp, email, kota).
  app.patch("/profile", { schema: { body: contactBodySchema } }, async (req) =>
    updateDojoContact(deps.pool, session(req).dojo_id, req.body as any));

  app.post("/athletes", { schema: createAthleteSchema }, async (req, reply) => {
    const result = await athletes.create(session(req), req.body as any);
    return reply.code(result.replayed ? 200 : 201).send(result);
  });

  app.patch("/athletes/:id", { schema: updateAthleteSchema }, async (req) => {
    const { id } = req.params as { id: string };
    return athletes.update(session(req), id, req.body as any);
  });

  // Pratinjau biaya sebelum/ sesudah perubahan kategori; tidak menulis data.
  app.post("/athletes/:id/quote", { schema: quoteAthleteSchema }, async (req) => {
    const { id } = req.params as { id: string };
    return athletes.update(session(req), id, req.body as any, true);
  });

  app.delete("/athletes/:id", { schema: deleteAthleteSchema }, async (req) => {
    const { id } = req.params as { id: string };
    const body = req.body as any;
    return athletes.remove(session(req), id, body.version);
  });

  // Pernyataan pelatih: kotak tersendiri, tidak mengunci atlet/bukti. Hanya mencatat waktu persetujuan.
  app.post("/declarations", { schema: acceptDeclarationsSchema }, async (req) =>
    athletes.acceptDeclarations(session(req), req.body as any));

  app.post("/payments", async (req, reply) => {
    if (!req.isMultipart()) throw badRequest("MULTIPART_REQUIRED", "Gunakan multipart/form-data");
    let id: string | undefined;
    let file: { name?: string; data: Buffer } | undefined;
    for await (const part of req.parts({ limits: { fileSize: deps.env.RECEIPT_MAX_BYTES, files: 1, fields: 2 } })) {
      if (part.type === "file") {
        const data = await part.toBuffer();
        if (part.file.truncated) throw new AppError(413, "FILE_TOO_LARGE", "Ukuran file melebihi batas");
        file = { name: part.filename, data };
      } else if (part.fieldname === "id") {
        id = String(part.value);
      }
    }
    if (!id || !UUID_RE.test(id)) throw badRequest("INVALID_UPLOAD_ID", "Field id (UUID) wajib diisi");
    if (!file || file.data.length === 0) throw badRequest("FILE_REQUIRED", "File bukti transfer wajib diisi");
    const mime = detectReceiptMime(file.data);
    if (!mime) throw new AppError(415, "UNSUPPORTED_FILE", "Hanya PDF, JPEG, atau PNG");
    const result = await payments.upload(session(req), {
      id: id.toLowerCase(), fileName: sanitizeFileName(file.name, mime), mime, data: file.data,
    });
    return reply.code(result.replayed ? 200 : 201).send(result);
  });

  app.delete("/payments/:id", { schema: { params: idParam } }, async (req) => {
    const { id } = req.params as { id: string };
    return payments.remove(session(req), id);
  });

  app.get("/payments/:id/content", { schema: { params: idParam, querystring: receiptQuery } }, async (req, reply) => {
    const { id } = req.params as { id: string };
    return sendReceipt(reply, await payments.content(session(req), id), (req.query as { inline?: string }).inline === "1");
  });
}
