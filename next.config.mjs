const isDev = process.env.NODE_ENV !== 'production'

// CSP: hanya sumber yang memang dipakai situs. 'unsafe-inline' di script masih perlu karena Next
// menyisipkan skrip hydration inline (nonce butuh render dinamis di semua halaman = situs jadi lambat).
// Dev butuh 'unsafe-eval' + websocket untuk hot reload.
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
  // Turnstile (captcha) dan peta Google Maps di footer tampil sebagai iframe.
  'frame-src https://challenges.cloudflare.com https://www.google.com',
  "frame-ancestors 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  ...(isDev ? [] : ['upgrade-insecure-requests']),
].join('; ')

/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    formats: ['image/webp'],
  },
  allowedDevOrigins: ['172.16.0.2'],
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=()' },
        ],
      },
      {
        // /api/* tidak diberi CSP halaman: backend sudah memasang CSP sendiri (mis. sandbox untuk bukti transfer).
        source: '/((?!api/).*)',
        headers: [
          { key: 'Content-Security-Policy', value: csp },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          // HSTS hanya di production: browser dipaksa HTTPS 1 tahun. Tanpa includeSubDomains supaya
          // subdomain lain yang belum HTTPS tidak ikut terkunci.
          ...(isDev ? [] : [{ key: 'Strict-Transport-Security', value: 'max-age=31536000' }]),
        ],
      },
    ]
  },
  // Portal pendaftaran memanggil /api/* (same-origin) supaya cookie sesi backend ikut terkirim tanpa CORS.
  // Dibaca saat `next build`; di production lebih baik Nginx yang meneruskan /api ke backend.
  async rewrites() {
    const backend = process.env.BACKEND_URL ?? 'http://127.0.0.1:4000'
    return [{ source: '/api/:path*', destination: `${backend}/:path*` }]
  },
  async redirects() {
    return [
      // Portal pendaftaran pindah ke rute nama event; link lama tetap jalan.
      // Ejaan berhuruf besar ditangani proxy.ts (pencocokan redirect di sini tidak peka huruf besar -> loop).
      { source: '/pendaftaran', destination: '/samurai-dream-cup-ii-2027', permanent: false },
      { source: '/pendaftaran/:path*', destination: '/samurai-dream-cup-ii-2027/:path*', permanent: false },
      {
        source: '/about/shihan',
        destination: '/about/erick-danurahardja',
        permanent: true,
      },
      {
        source: '/about/profile',
        destination: '/about/erick-danurahardja',
        permanent: true,
      },
    ]
  },
}

export default nextConfig
