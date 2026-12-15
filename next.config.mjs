/** @type {import('next').NextConfig} */
const nextConfig = {
  poweredByHeader: false,
  typescript: {
    ignoreBuildErrors: true,
  },
  images: {
    formats: ['image/webp'],
    // Next 16 hanya menerima kualitas yang terdaftar; 60 dipakai poster kejuaraan (gambar detail, cukup tajam).
    qualities: [60, 75],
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
