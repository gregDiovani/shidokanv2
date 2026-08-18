'use client'

import Image from 'next/image'
import SectionHeading from '@/components/SectionHeading'
import T from '@/components/T'

const partners = [
  { src: '/ourpartnership/hook-fight-gear.webp', name: 'Hook Fight Gear' },
  { src: '/ourpartnership/hokis-reptiles.webp', name: "Hoki's Reptiles" },
  { src: '/ourpartnership/pia-premium-slentak.webp', name: 'Pia Premium Slentak' },
  { src: '/ourpartnership/applied-nutrition.webp', name: 'Applied Nutrition' },
  { src: '/ourpartnership/hss.webp', name: 'HSS' },
  { src: '/ourpartnership/digi-travel.webp', name: 'Digi Travel' },
  { src: '/ourpartnership/mills.webp', name: 'Mills' },
  { src: '/ourpartnership/arcane-island.webp', name: 'Arcane Island' },
]

export default function PartnersSection() {
  const track = [...partners, ...partners]

  return (
    <section className="py-24 bg-[#0D0D0D] border-y border-white/5">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow={<T id="Didukung Oleh" en="Supported By" />}
          title={<T id="Mitra dan Pendukung Kami" en="Our Valued Partners & Supporters" />}
          centered
        />
      </div>

      <div className="mt-16 group relative overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
        <div className="flex w-max animate-marquee group-hover:[animation-play-state:paused]">
          {track.map((partner, i) => (
            <div
              key={`${partner.name}-${i}`}
              className="group/card relative mx-3 h-72 w-60 shrink-0 overflow-hidden border border-white/10 bg-[#111111]"
            >
              <Image
                src={partner.src}
                alt={partner.name}
                fill
                sizes="240px"
                className="object-contain p-6 transition-transform duration-500 group-hover/card:scale-105"
              />
              <div className="absolute inset-0 bg-gradient-to-t from-[#0A0A0A] via-[#0A0A0A]/30 to-transparent" />
              <p className="absolute bottom-0 left-0 right-0 p-4 font-display text-sm text-[#F2F2F2] uppercase tracking-wide leading-snug">
                {partner.name}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  )
}
