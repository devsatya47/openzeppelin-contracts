import { useEffect, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { Lock, PlayCircle } from 'lucide-react';
import { Page } from '../../components/Layout';
import { AgreeCheckbox } from '../../components/AgreeCheckbox';
import { ErrorNote, Notice, Spinner } from '../../components/ui';
import NotFound from '../NotFound';
import { api, mediaUrl } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { duration } from '../../lib/format';
import { useApi, useDocumentTitle } from '../../lib/hooks';
import type { Course, LessonOutline } from '../../lib/types';
import { coursePrice, LEVEL_LABEL } from './LearnersHub';

type Data = { course: Course; lessons: LessonOutline[]; access: { enrolled: boolean; isTeacher: boolean; isStaff: boolean; canWatch: boolean } };

function Player({ slug, lesson }: { slug: string; lesson: LessonOutline }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  useEffect(() => {
    setUrl(null);
    setError(null);
    api<{ url: string }>(`/learn/${slug}/lessons/${lesson.id}/play`).then((r) => setUrl(r.url), setError);
  }, [slug, lesson.id]);
  return (
    <div className="aspect-video w-full bg-black">
      {url ? (
        <iframe src={url} title={lesson.title} className="h-full w-full" loading="lazy" allow="accelerometer; gyroscope; autoplay; encrypted-media; picture-in-picture" allowFullScreen />
      ) : error ? (
        <div className="flex h-full items-center justify-center p-6"><ErrorNote error={error} /></div>
      ) : (
        <Spinner />
      )}
    </div>
  );
}

function Enrol({ course }: { course: Course }) {
  const { user } = useAuth();
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  if (!user) return <Link to={`/login?next=/learn/${course.slug}`} className="btn-gold w-full py-4">Sign in to enrol</Link>;
  return (
    <form
      className="space-y-4"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        setError(null);
        try {
          const r = await api<{ url: string | null }>(`/learn/${course.id}/enrol`, { body: { acceptTerms: agreed } });
          if (r.url) return void window.location.assign(r.url);
          window.location.reload();
        } catch (err) {
          setError(err);
          setBusy(false);
        }
      }}
    >
      <AgreeCheckbox checked={agreed} onChange={setAgreed}>
        I want access straight away. I understand that once I start watching a lesson I lose my 14-day right to cancel, and I agree to the{' '}
        <Link to="/legal/terms" target="_blank">Terms of Service</Link>.
      </AgreeCheckbox>
      <ErrorNote error={error} />
      <button className="btn-gold w-full py-4" disabled={busy || !agreed}>
        {busy ? 'Please wait…' : course.priceCents === 0 ? 'Enrol for free' : `Enrol for ${coursePrice(course)}`}
      </button>
    </form>
  );
}

export default function CoursePage() {
  const { slug } = useParams();
  const [params] = useSearchParams();
  const { data, loading, error, reload } = useApi<Data>(`/learn/${slug}`);
  const [current, setCurrent] = useState<LessonOutline | null>(null);
  const [confirming, setConfirming] = useState(!!params.get('enrolled'));
  useDocumentTitle(data?.course.title);

  // Back from Stripe: confirm the payment directly in case Stripe's notification hasn't arrived yet.
  const enrolledId = params.get('enrolled');
  useEffect(() => {
    if (!enrolledId) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const r = await api<{ status: string }>(`/learn/enrolments/${enrolledId}/sync`, { body: {} });
        if (r.status === 'active' || ++tries >= 5) {
          setConfirming(false);
          return reload();
        }
      } catch {
        return setConfirming(false);
      }
      timer = setTimeout(check, 2000);
    };
    check();
    return () => clearTimeout(timer);
  }, [enrolledId, reload]);

  if (loading && !data) return <Spinner />;
  if (error || !data) return <NotFound />;
  const { course: c, lessons, access } = data;
  const watchable = (l: LessonOutline) => l.hasVideo && (access.canWatch || l.preview);
  const playing = current ?? (access.canWatch ? lessons.find((l) => l.hasVideo) ?? null : null);
  const total = lessons.reduce((t, l) => t + l.durationSeconds, 0);

  return (
    <Page className="py-12">
      <Link to="/learn" className="text-[11px] uppercase tracking-[0.2em] text-faint hover:text-gold">← Learner’s Hub</Link>
      {c.status !== 'approved' && <div className="mt-6"><Notice tone="warn">This course is {c.status}{c.reviewNote ? ` (${c.reviewNote})` : ''}. {access.enrolled ? 'You keep your access.' : 'It is not on sale.'}</Notice></div>}
      {confirming && <div className="mt-6"><Notice>Confirming your payment with Stripe…</Notice></div>}
      {access.enrolled && enrolledId && !confirming && <div className="mt-6"><Notice tone="ok">You’re enrolled. Enjoy the course!</Notice></div>}

      <div className="mt-6 grid gap-10 lg:grid-cols-[minmax(0,1fr)_380px]">
        <div className="space-y-8">
          {playing ? (
            <div>
              <Player slug={c.slug} lesson={playing} />
              <h2 className="mt-4 font-serif text-2xl">{playing.title}</h2>
              {playing.description && <p className="mt-2 whitespace-pre-line text-sm text-mute">{playing.description}</p>}
            </div>
          ) : (
            <div className="relative aspect-video overflow-hidden bg-ink-3">
              {c.coverUrl && <img src={mediaUrl(c.coverUrl)} alt="" className="h-full w-full object-cover" />}
            </div>
          )}
          <div>
            <div className="eyebrow">{LEVEL_LABEL[c.level]}</div>
            <h1 className="mt-3 text-4xl leading-tight sm:text-5xl">{c.title}</h1>
            {c.subtitle && <p className="mt-3 text-lg text-mute">{c.subtitle}</p>}
            <p className="mt-3 text-sm text-faint">
              Taught by <Link to={`/galleries/${c.teacher.slug}`} className="text-gold">{c.teacher.name}</Link> · {lessons.length} lessons{total ? ` · ${duration(total)}` : ''}
            </p>
          </div>
          <p className="whitespace-pre-line leading-relaxed text-mute">{c.description}</p>
        </div>

        <aside className="space-y-6">
          {!access.canWatch && (
            <div className="card space-y-5 p-6">
              <div className="font-serif text-4xl text-gold">{coursePrice(c)}</div>
              <p className="text-sm text-mute">All {lessons.length} lessons. Watch any time, as often as you like.</p>
              {c.status === 'approved' ? <Enrol course={c} /> : <Notice tone="warn">Not available for new students.</Notice>}
            </div>
          )}
          <div className="border border-line">
            <div className="border-b border-line px-5 py-4 text-[10px] uppercase tracking-[0.2em] text-faint">Course content</div>
            <ol>
              {lessons.map((l, i) => {
                const can = watchable(l);
                const active = playing?.id === l.id;
                return (
                  <li key={l.id}>
                    <button
                      type="button"
                      disabled={!can}
                      onClick={() => (setCurrent(l), window.scrollTo({ top: 0, behavior: 'smooth' }))}
                      className={`flex w-full items-start gap-3 border-b border-line px-5 py-4 text-left text-sm last:border-0 ${active ? 'bg-gold/[0.06] text-gold' : can ? 'hover:bg-ink-3' : 'cursor-default text-faint'}`}
                    >
                      {can ? <PlayCircle size={16} className="mt-0.5 shrink-0" /> : <Lock size={14} className="mt-0.5 shrink-0" />}
                      <span className="flex-1">
                        <span className="text-faint">{i + 1}. </span>{l.title}
                        {l.preview && !access.canWatch && <span className="ml-2 text-[10px] uppercase tracking-[0.15em] text-gold">Free preview</span>}
                      </span>
                      <span className="shrink-0 text-xs text-faint">{duration(l.durationSeconds)}</span>
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
          {access.isTeacher && <Link to="/vendor?tab=courses" className="btn-outline w-full">Manage this course</Link>}
        </aside>
      </div>
    </Page>
  );
}
