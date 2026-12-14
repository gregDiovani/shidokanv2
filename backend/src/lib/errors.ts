export class AppError extends Error {
  constructor(
    public statusCode: number,
    public code: string,
    message: string,
    public details?: Record<string, unknown>,
  ) {
    super(message);
  }
}

export const badRequest = (code: string, message: string, details?: Record<string, unknown>) =>
  new AppError(400, code, message, details);
export const unauthorized = () => new AppError(401, "UNAUTHORIZED", "Sesi tidak valid, silakan login ulang");
export const forbidden = (message = "Akses ditolak") => new AppError(403, "FORBIDDEN", message);
export const notFound = (message = "Data tidak ditemukan") => new AppError(404, "NOT_FOUND", message);
export const conflict = (code: string, message: string, details?: Record<string, unknown>) =>
  new AppError(409, code, message, details);
export const serviceUnavailable = () =>
  new AppError(503, "SERVICE_UNAVAILABLE", "Layanan sementara tidak tersedia, coba lagi");
