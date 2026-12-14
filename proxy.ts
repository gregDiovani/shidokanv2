import { NextResponse, type NextRequest } from 'next/server'
import { REGISTRATION_PATH } from '@/lib/registration/event-info'

// Rute di Next peka huruf besar; /Samurai-Dream-Cup-II-2027 (dari poster/WA) diarahkan ke huruf kecil.
// Tidak dipasang di redirects() next.config karena pencocokan di sana tidak peka huruf besar (jadi loop).
export function proxy(req: NextRequest) {
  const { pathname } = req.nextUrl
  const lower = pathname.toLowerCase()
  if (lower === pathname || !(lower === REGISTRATION_PATH || lower.startsWith(`${REGISTRATION_PATH}/`))) {
    return NextResponse.next()
  }
  const url = req.nextUrl.clone()
  url.pathname = lower
  return NextResponse.redirect(url, 308)
}

export const config = {
  // Lewati aset & API supaya proxy hanya menyentuh halaman.
  matcher: ['/((?!_next/|api/|images/|favicon).*)'],
}
