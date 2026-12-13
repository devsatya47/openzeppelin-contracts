import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Upload } from 'tus-js-client';
import { ArrowDown, ArrowUp, Eye, Trash2, UploadCloud } from 'lucide-react';
import { Page } from '../../components/Layout';
import { MediaUploader } from '../../components/MediaUploader';
import { AgreeCheckbox } from '../../components/AgreeCheckbox';
import { ErrorNote, Field, Notice, Spinner, StatusPill } from '../../components/ui';
import { api } from '../../lib/api';
import { duration, money } from '../../lib/format';
import { useDocumentTitle, usePlatformConfig } from '../../lib/hooks';
import type { Course, Media, TeacherLesson } from '../../lib/types';
import { LEVEL_LABEL } from '../learn/LearnersHub';

type UploadInfo = { videoId: string; upload: { endpoint: string; headers: Record<string, string> } };

/** One lesson: title, preview flag, and its video (uploaded straight from the browser to Bunny Stream). */
function LessonRow({ lesson, index, count, videoEnabled, onChange, onMove }: { lesson: TeacherLesson; index: number; count: number; videoEnabled: boolean; onChange: () => void; onMove: (to: number) => void }) {
  const [title, setTitle] = useState(lesson.title);
  const [preview, setPreview] = useState(lesson.preview);
  useEffect(() => setPreview(lesson.preview), [lesson.preview]);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const upload = useRef<Upload | null>(null);

  // While Bunny is processing a video, check on it every 10 seconds.
  useEffect(() => {
    if (!['uploading', 'processing'].includes(lesson.videoStatus) || progress !== null) return;
    const t = setInterval(() => api(`/learn/teach/lessons/${lesson.id}/video/refresh`, { body: {} }).then(onChange, () => {}), 10_000);
    return () => clearInterval(t);
  }, [lesson.id, lesson.videoStatus, progress, onChange]);
  useEffect(() => () => void upload.current?.abort(), []);

  const save = (body: object) => api(`/learn/teach/lessons/${lesson.id}`, { method: 'PATCH', body }).then(onChange, setError);
  const start = async (f: File) => {
    setError(null);
    try {
      const info = await api<UploadInfo>(`/learn/teach/lessons/${lesson.id}/video`, { body: {} });
      setProgress(0);
      upload.current = new Upload(f, {
        endpoint: info.upload.endpoint,
        headers: info.upload.headers,
        metadata: { filetype: f.type, title: lesson.title },
        retryDelays: [0, 3000, 10000, 30000],
        chunkSize: 50 * 1024 * 1024,
        onProgress: (sent, total) => setProgress(Math.round((sent / total) * 100)),
        onError: (e) => {
          setProgress(null);
          setError(`Upload failed: ${e.message}`);
        },
        onSuccess: () => {
          setProgress(null);
          api(`/learn/teach/lessons/${lesson.id}/video/refresh`, { body: {} }).finally(onChange);
        },
      });
      upload.current.start();
    } catch (e) {
      setError(e);
    }
  };

  const status =
    progress !== null ? `Uploading ${progress}%` : lesson.videoStatus === 'none' ? 'No video yet' : lesson.videoStatus === 'ready' ? `Video ready · ${duration(lesson.durationSeconds)}` : lesson.videoStatus === 'failed' ? 'Video failed: upload it again' : 'Processing video…';

  return (
    <div className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-3">
        <span className="flex flex-col text-faint">
          <button type="button" onClick={() => onMove(index - 1)} disabled={index === 0} className="hover:text-gold disabled:opacity-20" aria-label="Move up"><ArrowUp size={14} /></button>
          <button type="button" onClick={() => onMove(index + 1)} disabled={index === count - 1} className="hover:text-gold disabled:opacity-20" aria-label="Move down"><ArrowDown size={14} /></button>
        </span>
        <span className="font-serif text-xl text-faint">{index + 1}</span>
        <input value={title} onChange={(e) => setTitle(e.target.value)} onBlur={() => title !== lesson.title && save({ title })} className="field min-w-[200px] flex-1 py-2" aria-label="Lesson title" />
        <label className="flex items-center gap-2 text-xs text-mute">
          <input type="checkbox" checked={preview} onChange={(e) => (setPreview(e.target.checked), save({ preview: e.target.checked }))} className="accent-[#D4AF37]" /> Free preview
        </label>
        <button
          type="button"
          onClick={async () => {
            if (!window.confirm(`Delete lesson “${lesson.title}” and its video?`)) return;
            await api(`/learn/teach/lessons/${lesson.id}`, { method: 'DELETE' });
            onChange();
          }}
          className="text-faint hover:text-bad"
          aria-label="Delete lesson"
        >
          <Trash2 size={16} />
        </button>
      </div>
      <div className="flex flex-wrap items-center gap-3 pl-10 text-sm">
        <span className={lesson.videoStatus === 'ready' && progress === null ? 'text-ok' : 'text-mute'}>{status}</span>
        {progress !== null && <div className="h-1 w-40 bg-line"><div className="h-1 bg-gold" style={{ width: `${progress}%` }} /></div>}
        {videoEnabled && progress === null && (
          <>
            <input ref={file} type="file" accept="video/*" hidden onChange={(e) => e.target.files?.[0] && start(e.target.files[0])} />
            <button type="button" onClick={() => file.current?.click()} className="btn-ghost btn-sm"><UploadCloud size={13} /> {lesson.videoId ? 'Replace video' : 'Upload video'}</button>
          </>
        )}
        {lesson.videoStatus === 'ready' && (
          <button type="button" onClick={() => api<{ url: string }>(`/learn/teach/lessons/${lesson.id}/play`).then((r) => setPreviewUrl(r.url), setError)} className="btn-ghost btn-sm">
            <Eye size={13} /> Watch
          </button>
        )}
      </div>
      <ErrorNote error={error} />
      {previewUrl && (
        <div className="aspect-video bg-black">
          <iframe src={previewUrl} title={lesson.title} className="h-full w-full" allow="encrypted-media; picture-in-picture" allowFullScreen />
        </div>
      )}
    </div>
  );
}

export default function CourseEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { courseTeacherShare } = usePlatformConfig();
  useDocumentTitle(id ? 'Edit course' : 'New course');
  const [f, setF] = useState({ title: '', subtitle: '', description: '', level: 'all', price: '' });
  const [cover, setCover] = useState<Media[]>([]);
  const [course, setCourse] = useState<Course | null>(null);
  const [lessons, setLessons] = useState<TeacherLesson[]>([]);
  const [videoEnabled, setVideoEnabled] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [newLesson, setNewLesson] = useState('');
  const [loaded, setLoaded] = useState(!id);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState<string | null>(null);

  // Several refreshes can overlap (adding lessons quickly, uploads finishing): only the newest one is applied.
  const latest = useRef(0);
  const load = async () => {
    if (!id) return;
    const n = ++latest.current;
    const r = await api<{ course: Course; lessons: TeacherLesson[]; videoEnabled: boolean }>(`/learn/teach/${id}`);
    if (n !== latest.current) return;
    setCourse(r.course);
    setLessons(r.lessons);
    setVideoEnabled(r.videoEnabled);
    setF({ title: r.course.title, subtitle: r.course.subtitle, description: r.course.description, level: r.course.level, price: String(r.course.priceCents / 100) });
    setCover(r.course.coverUrl ? [{ kind: 'image', url: r.course.coverUrl, thumbUrl: r.course.coverThumbUrl ?? r.course.coverUrl, width: null, height: null }] : []);
    setLoaded(true);
  };
  useEffect(() => {
    load().catch(setError);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
  if (!loaded) return error ? <Page className="py-20"><ErrorNote error={error} /></Page> : <Spinner />;

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const priceCents = Math.round(Number(f.price || 0) * 100);
  const body = () => ({ title: f.title, subtitle: f.subtitle, description: f.description, level: f.level, priceCents, coverUrl: cover[0]?.url ?? null, coverThumbUrl: cover[0]?.thumbUrl ?? null });

  const saveCourse = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSaved(null);
    try {
      if (!id) {
        const r = await api<{ course: Course }>('/learn/teach', { body: { ...body(), acceptTerms: agreed } });
        return navigate(`/vendor/courses/${r.course.id}`, { replace: true });
      }
      await api(`/learn/teach/${id}`, { method: 'PATCH', body: body() });
      setSaved('Course details saved.');
      load();
    } catch (err) {
      setError(err);
    }
  };
  const addLesson = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLesson.trim()) return;
    try {
      await api(`/learn/teach/${id}/lessons`, { body: { title: newLesson.trim() } });
      setNewLesson('');
      load();
    } catch (err) {
      setError(err);
    }
  };
  const move = async (from: number, to: number) => {
    if (to < 0 || to >= lessons.length) return;
    const next = [...lessons];
    const [m] = next.splice(from, 1);
    next.splice(to, 0, m);
    setLessons(next);
    await api(`/learn/teach/${id}/lessons/order`, { method: 'PUT', body: { ids: next.map((l) => l.id) } }).catch(setError);
  };
  const submit = async () => {
    setError(null);
    try {
      await api(`/learn/teach/${id}`, { method: 'PATCH', body: body() });
      await api(`/learn/teach/${id}/submit`, { body: {} });
      setSaved('Sent for review. We’ll publish it once it has been checked.');
      load();
    } catch (err) {
      setError(err);
    }
  };

  return (
    <Page className="py-12">
      <Link to="/vendor?tab=courses" className="text-[11px] uppercase tracking-[0.2em] text-faint hover:text-gold">← Vendor portal</Link>
      <div className="mb-10 mt-4 flex flex-wrap items-center gap-4">
        <h1 className="text-5xl">{id ? 'Edit course' : 'New course'}</h1>
        {course && <StatusPill status={course.status} />}
        {course && <Link to={`/learn/${course.slug}`} className="btn-ghost btn-sm ml-auto">Preview course page</Link>}
      </div>
      {course?.reviewNote && <div className="mb-6 max-w-4xl"><Notice tone="warn">Review note: {course.reviewNote}</Notice></div>}

      <form className="grid max-w-4xl gap-5 sm:grid-cols-2" onSubmit={saveCourse}>
        <div className="sm:col-span-2"><Field label="Course title"><input value={f.title} onChange={set('title')} className="field" required minLength={4} placeholder="e.g. Watercolour Foundations" /></Field></div>
        <div className="sm:col-span-2"><Field label="Subtitle"><input value={f.subtitle} onChange={set('subtitle')} className="field" maxLength={200} placeholder="What students will be able to do" /></Field></div>
        <Field label="Level">
          <select value={f.level} onChange={set('level')} className="field">{Object.entries(LEVEL_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
        </Field>
        <Field label="Price (USD)" hint={priceCents ? `You earn ${money(Math.floor(priceCents * courseTeacherShare), 'USD', { decimals: true })} (${Math.round(courseTeacherShare * 100)}%) per student.` : 'Enter 0 for a free course.'}>
          <input value={f.price} onChange={set('price')} className="field" inputMode="decimal" required />
        </Field>
        <div className="sm:col-span-2"><Field label="Description" hint="What the course covers, who it is for, and what materials students need."><textarea value={f.description} onChange={set('description')} rows={6} className="field" /></Field></div>
        <div className="sm:col-span-2">
          <span className="label">Cover image (landscape works best)</span>
          <MediaUploader value={cover} onChange={(m) => setCover(m.slice(-1))} />
        </div>
        {!id && (
          <div className="sm:col-span-2">
            <AgreeCheckbox checked={agreed} onChange={setAgreed}>
              I agree to the course terms in the <Link to="/legal/seller-agreement" target="_blank">Seller Agreement</Link> (section 10): a {Math.round(courseTeacherShare * 100)}% share paid 14 days after each sale,
              and I own or have permission to use everything in my course.
            </AgreeCheckbox>
          </div>
        )}
        <div className="space-y-3 sm:col-span-2">
          {saved && <Notice tone="ok">{saved}</Notice>}
          <ErrorNote error={error} />
          <button className="btn-gold" disabled={!id && !agreed}>{id ? 'Save details' : 'Create course and add lessons'}</button>
        </div>
      </form>

      {id && (
        <section className="mt-16 max-w-4xl space-y-4">
          <h2 className="text-3xl">Lessons</h2>
          {!videoEnabled && (
            <Notice tone="warn">Video uploads switch on once Curated Art has connected its video service. You can already add and arrange your lessons.</Notice>
          )}
          {lessons.map((l, i) => (
            <LessonRow key={l.id} lesson={l} index={i} count={lessons.length} videoEnabled={videoEnabled} onChange={load} onMove={(to) => move(i, to)} />
          ))}
          <form onSubmit={addLesson} className="flex gap-3">
            <input value={newLesson} onChange={(e) => setNewLesson(e.target.value)} className="field flex-1" placeholder="New lesson title" />
            <button className="btn-outline">Add lesson</button>
          </form>
          <p className="text-xs text-faint">Tick “Free preview” on one or two lessons so visitors can try before they enrol. Videos up to several GB upload directly and resume if your connection drops.</p>
          {course && ['draft', 'rejected', 'unpublished'].includes(course.status) && (
            <div className="border-t border-line pt-6">
              <button onClick={submit} className="btn-gold">Submit for review</button>
            </div>
          )}
        </section>
      )}
    </Page>
  );
}
