'use client'

import { motion } from 'framer-motion'
import SectionHeading from '@/components/SectionHeading'
import T from '@/components/T'
import { useLanguage } from '@/lib/i18n'

const rounds = [
  {
    number: '01',
    name: { id: 'Full Contact Karate', en: 'Full Contact Karate' },
    description: {
      id: 'Pada ronde Karate, pertandingan menggunakan prinsip dasar Full Contact Karate. Serangan tangan dan kaki dengan kontak penuh, penekanan pada teknik, ketahanan, dan semangat bertanding. K.O diperbolehkan sesuai regulasi. Tidak menggunakan sarung tinju.',
      en: 'In the Karate round, the match follows the core principles of Full Contact Karate. Full-contact hand and foot strikes, with emphasis on technique, endurance, and fighting spirit. K.O. is allowed per regulation. No boxing gloves are used.',
    },
    tests: {
      id: ['Timing', 'Distance', 'Power', 'Spirit'],
      en: ['Timing', 'Distance', 'Power', 'Spirit'],
    },
  },
  {
    number: '02',
    name: { id: 'Kick Boxing', en: 'Kick Boxing' },
    description: {
      id: 'Setelah ronde Karate, pertandingan berlanjut ke ronde Kick Boxing. Menggunakan sarung tinju, punch, kick, dan knee diperbolehkan sesuai aturan yang berlaku. Ritme pertandingan lebih cepat dan kombinasi serangan menjadi faktor utama.',
      en: 'After the Karate round, the match moves into the Kick Boxing round. Boxing gloves are used, with punches, kicks, and knees allowed per regulation. The pace is faster and combination striking becomes the key factor.',
    },
    tests: {
      id: ['Boxing Skill', 'Combination', 'Footwork', 'Ring Control', 'Fight IQ'],
      en: ['Boxing Skill', 'Combination', 'Footwork', 'Ring Control', 'Fight IQ'],
    },
  },
  {
    number: '03',
    name: { id: 'Grappling', en: 'Grappling' },
    description: {
      id: 'Ronde terakhir adalah kombinasi Striking dan Grappling. Atlet diperbolehkan menjatuhkan lawan ke matras untuk mencari kemenangan melalui teknik kontrol maupun submission sesuai regulasi yang berlaku.',
      en: 'The final round combines Striking and Grappling. Athletes may take their opponent down to the mat to seek victory through control or submission techniques per regulation.',
    },
    tests: {
      id: ['Takedown', 'Positional Control', 'Submission', 'Escape', 'Ground Strategy'],
      en: ['Takedown', 'Positional Control', 'Submission', 'Escape', 'Ground Strategy'],
    },
  },
]

export default function TriathlonSection() {
  const { lang } = useLanguage()

  return (
    <section className="py-24 bg-[#0A0A0A]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <SectionHeading
          eyebrow={<T id="Triathlon of Martial Arts" en="Triathlon of Martial Arts" />}
          title={
            <T
              id="Apa Itu Triathlon of Martial Arts?"
              en="What Is Triathlon of Martial Arts?"
            />
          }
          subtitle={
            <T
              id="Ujian tertinggi bagi seorang martial artist yang utuh. Shidokan Triathlon adalah format pertandingan khas Shidokan yang menggabungkan tiga disiplin bela diri dalam satu pertandingan untuk menguji kemampuan petarung secara menyeluruh — dalam jarak jauh, jarak menengah, maupun pertarungan di clinch dan ground."
              en="The ultimate test of a complete martial artist. Shidokan Triathlon is Shidokan's signature match format, combining three martial arts disciplines in a single bout to test a fighter's ability in full — at long range, mid range, and in the clinch and on the ground."
            />
          }
        />

        {/* Rounds */}
        <div className="mt-16 mb-4">
          <motion.p
            initial={{ opacity: 0 }}
            whileInView={{ opacity: 1 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
            className="font-display text-[#DC2626] tracking-[0.2em] uppercase text-sm font-semibold mb-12"
          >
            <T id="Tiga Disiplin. Satu Juara." en="Three Disciplines. One Champion." />
          </motion.p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          {rounds.map((round, i) => (
            <motion.div
              key={round.number}
              initial={{ opacity: 0, y: 32 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: '-60px' }}
              transition={{ duration: 0.5, ease: 'easeOut', delay: i * 0.1 }}
              className="group bg-[#111111]/80 backdrop-blur-sm border border-white/5 p-6 hover:border-[#DC2626]/30 transition-all duration-300"
            >
              <div className="flex items-start gap-4 mb-4">
                <span className="font-display text-4xl text-[#DC2626]/40 leading-none group-hover:text-[#DC2626]/60 transition-colors">
                  {round.number}
                </span>
                <h3 className="font-display font-bold text-[#F2F2F2] text-xl uppercase tracking-wide mt-1">
                  {lang === 'id' ? round.name.id : round.name.en}
                </h3>
              </div>
              <p className="text-[#888888] text-sm font-sans leading-relaxed mb-5">
                {lang === 'id' ? round.description.id : round.description.en}
              </p>
              <div>
                <p className="text-[#555555] text-xs font-sans tracking-wider uppercase mb-2">
                  <T id="Ronde ini menguji" en="This round tests" />
                </p>
                <div className="flex flex-wrap gap-2">
                  {(lang === 'id' ? round.tests.id : round.tests.en).map((tag) => (
                    <span
                      key={tag}
                      className="text-xs font-sans text-[#888888] border border-white/10 px-2.5 py-1 uppercase tracking-wide"
                    >
                      {tag}
                    </span>
                  ))}
                </div>
              </div>
            </motion.div>
          ))}
        </div>

        {/* Philosophy */}
        <motion.div
          initial={{ opacity: 0, y: 20 }}
          whileInView={{ opacity: 1, y: 0 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6 }}
          className="mt-20 border-t border-white/5 pt-16 grid grid-cols-1 lg:grid-cols-3 gap-16"
        >
          <div>
            <SectionHeading
              eyebrow={<T id="Filosofi" en="Philosophy" />}
              title={<T id="Petarung yang Lengkap" en="The Complete Fighter" />}
            />
          </div>
          <div className="lg:col-span-2 space-y-4 text-[#888888] font-sans text-base leading-relaxed">
            <p>
              <T
                id="Triathlon bukan sekadar menggabungkan tiga cabang olahraga. Triathlon adalah filosofi Shidokan yang mendorong setiap praktisi menjadi petarung dengan kemampuan dan teknik yang lengkap."
                en="Triathlon is not simply the combination of three sports. It is a Shidokan philosophy that pushes every practitioner to become a fighter with complete skill and technique."
              />
            </p>
            <p>
              <T
                id="Seorang juara Triathlon bukan hanya memiliki pukulan yang kuat atau tendangan yang cepat, tetapi juga mampu beradaptasi, berpikir, dan bertahan dalam berbagai bentuk pertarungan."
                en="A Triathlon champion does not only have a powerful punch or a fast kick — they can also adapt, think, and endure across every form of combat."
              />
            </p>
          </div>
        </motion.div>

        {/* International Tradition + Objectives */}
        <div className="mt-20 grid grid-cols-1 lg:grid-cols-2 gap-16">
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6 }}
          >
            <h3 className="font-display font-bold text-[#F2F2F2] text-2xl uppercase tracking-wide mb-4">
              <T id="Tradisi Internasional" en="International Tradition" />
            </h3>
            <div className="space-y-4 text-[#888888] font-sans text-base leading-relaxed">
              <p>
                <T
                  id="Selama bertahun-tahun, format Triathlon telah menjadi salah satu pertandingan paling bergengsi dalam lingkungan Shidokan internasional. Atlet dari berbagai negara dituntut menunjukkan kemampuan lintas disiplin, bukan hanya keunggulan pada satu gaya bertarung."
                  en="Over the years, the Triathlon format has become one of the most prestigious matches within the international Shidokan community. Athletes from many countries are required to show cross-disciplinary ability, not just excellence in a single style."
                />
              </p>
              <p>
                <T
                  id="Format ini menjadi ciri khas Shidokan karena memadukan semangat karate full contact dengan efektivitas kickboxing dan grappling dalam satu sistem kompetisi."
                  en="This format is a defining trait of Shidokan, blending the spirit of full contact karate with the effectiveness of kickboxing and grappling in a single competition system."
                />
              </p>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true }}
            transition={{ duration: 0.6, delay: 0.1 }}
          >
            <h3 className="font-display font-bold text-[#F2F2F2] text-2xl uppercase tracking-wide mb-4">
              <T id="Tujuan" en="Objectives" />
            </h3>
            <p className="text-[#888888] font-sans text-base leading-relaxed mb-4">
              <T id="Melalui Triathlon, Shidokan bertujuan untuk:" en="Through Triathlon, Shidokan aims to:" />
            </p>
            <ul className="space-y-3">
              {[
                {
                  id: 'Mengembangkan martial artist yang lengkap.',
                  en: 'Develop the complete martial artist.',
                },
                {
                  id: 'Menguji kemampuan bertanding dalam berbagai situasi.',
                  en: "Test a fighter's ability across varied situations.",
                },
                {
                  id: 'Mendorong adaptasi terhadap perubahan strategi lawan.',
                  en: "Encourage adaptation to an opponent's changing strategy.",
                },
                {
                  id: 'Menanamkan sportivitas, disiplin, dan semangat Bushido.',
                  en: 'Instill sportsmanship, discipline, and the Bushido spirit.',
                },
                {
                  id: 'Menjadikan kemenangan sebagai hasil dari kemampuan menyeluruh, bukan hanya spesialisasi pada satu disiplin.',
                  en: 'Make victory the result of complete ability, not specialization in a single discipline.',
                },
              ].map((item) => (
                <li key={item.en} className="flex items-start gap-3 text-[#888888] font-sans text-base leading-relaxed">
                  <span className="mt-2 block w-1.5 h-1.5 shrink-0 bg-[#DC2626]" />
                  <span>{lang === 'id' ? item.id : item.en}</span>
                </li>
              ))}
            </ul>
            <p className="mt-6 text-[#888888] font-sans text-base leading-relaxed">
              <T
                id="Triathlon adalah representasi dari filosofi bahwa seorang petarung sejati harus mampu menghadapi berbagai bentuk pertarungan dengan keterampilan, keberanian, dan integritas."
                en="Triathlon represents the philosophy that a true fighter must be able to face every form of combat with skill, courage, and integrity."
              />
            </p>
          </motion.div>
        </div>
      </div>
    </section>
  )
}
