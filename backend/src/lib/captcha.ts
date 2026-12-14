import { serviceUnavailable } from "./errors";

/**
 * Verifikasi captcha untuk login setelah beberapa kali salah.
 * siteKey dikirim ke browser (lewat detail error) supaya frontend tidak perlu dibangun ulang
 * saat kunci diganti; secret hanya ada di backend.
 */
export interface CaptchaVerifier {
  readonly siteKey: string;
  verify(token: string, ip: string): Promise<boolean>;
}

const SITEVERIFY = "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Cloudflare Turnstile. null bila kunci belum diisi: captcha nonaktif, batas percobaan tetap berlaku. */
export function turnstileVerifier(siteKey?: string, secret?: string): CaptchaVerifier | null {
  if (!siteKey || !secret) return null;
  return {
    siteKey,
    async verify(token, ip) {
      let res: Response;
      try {
        res = await fetch(SITEVERIFY, {
          method: "POST",
          body: new URLSearchParams({ secret, response: token, remoteip: ip }),
          signal: AbortSignal.timeout(5000),
        });
      } catch {
        // Cloudflare tidak bisa dihubungi: tolak (fail closed) daripada melewatkan captcha.
        throw serviceUnavailable();
      }
      if (!res.ok) throw serviceUnavailable();
      const data = (await res.json()) as { success?: boolean };
      return data.success === true;
    },
  };
}
