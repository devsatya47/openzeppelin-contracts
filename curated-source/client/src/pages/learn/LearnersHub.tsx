import { useState } from 'react';
import { Link } from 'react-router-dom';
import { GraduationCap, Infinity as Forever, PlayCircle, Sparkles } from 'lucide-react';
import { Page } from '../../components/Layout';
import { Empty, SectionHeading, Spinner } from '../../components/ui';
import { mediaUrl } from '../../lib/api';
import { duration, money } from '../../lib/format';
import { useApi, useDocumentTitle } from '../../lib/hooks';
import type { Course, CourseLevel } from '../../lib/types';

export const LEVEL_LABEL: Record<CourseLevel, string> = { beginner: 'Beginner', intermediate: 'Intermediate', advanced: 'Advanced', all: 'All levels' };
export const coursePrice = (c: Pick<Course, 'priceCents' | 'currency'>) => (c.priceCents === 0 ? 'Free' : money(c.priceCents, c.currency));

export function CourseCard({ c }: { c: Course }) {
  return (
    <Link to={`/learn/${c.slug}`} className="group block border border-line transition-colors hover:border-gold/40">
      <div className="relative aspect-video overflow-hidden bg-ink-3">
        {c.coverThumbUrl && <img src={mediaUrl(c.coverThumbUrl)} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />}
        <PlayCircle size={40} strokeWidth={1} className="absolute bottom-3 right-3 text-bone/80" />
      </div>
      <div className="space-y-2 p-5">
        <div className="text-[10px] uppercase tracking-[0.2em] text-gold">{LEVEL_LABEL[c.level]}</div>
        <h3 className="font-serif text-2xl leading-tight transition-colors group-hover:text-gold">{c.title}</h3>
        {c.subtitle && <p className="line-clamp-2 text-sm text-mute">{c.subtitle}</p>}
        <p className="text-xs text-faint">by {c.teacher.name}</p>
        <div className="flex items-end justify-between border-t border-line pt-3">
          <span className="text-xs text-faint">{c.lessonCount} lessons{c.totalSeconds ? ` · ${duration(c.totalSeconds)}` : ''}</span>
          <span className="font-serif text-xl text-gold">{coursePrice(c)}</span>
        </div>
      </div>
    </Link>
  );
}

export default function LearnersHub() {
  useDocumentTitle("Learner's Hub");
  const [level, setLevel] = useState('');
  const { data, loading } = useApi<{ courses: Course[] }>(`/learn${level ? `?level=${level}` : ''}`);
  return (
    <>
      <section className="border-b border-line">
        <Page className="py-20">
          <div className="eyebrow mb-4">Learner’s Hub</div>
          <h1 className="max-w-4xl text-5xl leading-[1.05] sm:text-7xl">
            Learn from the <span className="italic text-gold">pros.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-mute">
            Video courses taught by the artists and galleries of Curated Art: techniques, materials, composition and the business of art, at your own pace.
          </p>
          <div className="mt-10 grid max-w-3xl gap-6 text-sm text-mute sm:grid-cols-3">
            <div className="flex gap-3"><GraduationCap size={20} className="shrink-0 text-gold" /> Taught by working artists</div>
            <div className="flex gap-3"><Forever size={20} className="shrink-0 text-gold" /> Watch any time, as often as you like</div>
            <div className="flex gap-3"><Sparkles size={20} className="shrink-0 text-gold" /> Free preview lessons</div>
          </div>
        </Page>
      </section>
      <Page className="py-16">
        <SectionHeading
          eyebrow="Courses"
          title="Start learning"
          action={
            <select value={level} onChange={(e) => setLevel(e.target.value)} className="field max-w-[200px]" aria-label="Level">
              <option value="">All levels</option>
              {(['beginner', 'intermediate', 'advanced'] as const).map((l) => <option key={l} value={l}>{LEVEL_LABEL[l]}</option>)}
            </select>
          }
        />
        {loading && !data ? <Spinner /> : data?.courses.length ? (
          <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">{data.courses.map((c) => <CourseCard key={c.id} c={c} />)}</div>
        ) : (
          <Empty title="The first courses are being recorded">Check back soon for courses from our artists.</Empty>
        )}
        <div className="mt-20 flex flex-wrap items-center justify-between gap-6 border border-line p-8">
          <div>
            <h3 className="font-serif text-3xl">Teach on Curated Art</h3>
            <p className="mt-2 text-sm text-mute">Artists and galleries selling with us can publish video courses from their vendor portal and earn 50% of every sale.</p>
          </div>
          <Link to="/vendor?tab=courses" className="btn-outline">Create a course</Link>
        </div>
      </Page>
    </>
  );
}
