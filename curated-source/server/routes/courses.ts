import { Router } from 'express';
import { z } from 'zod';
import { and, asc, count, desc, eq, inArray, sql } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import { COURSE_LEVELS, courses, enrolments, galleries, lessons, users } from '../db/schema';
import { currentUser, requireAuth, requirePermission } from '../lib/auth';
import { can } from '../lib/rbac';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { audit } from '../lib/audit';
import { acceptTermsSchema, POLICIES_VERSION } from '../lib/legal';
import { slugify, uniqueSuffix } from '../lib/util';
import { createUpload, deleteVideo, playerUrl, videoEnabled, videoState } from '../lib/bunny';
import { activeEnrolment, refundEnrolment, startEnrolment, syncCoursePayment, teacherShare } from '../lib/courses';

export const coursesRouter = Router();
const origin = (req: { protocol: string; get(h: string): string | undefined }) => `${req.protocol}://${req.get('host')}`;
type Course = typeof courses.$inferSelect;
type Lesson = typeof lessons.$inferSelect;

/** Lessons as shown in a course outline: no video ids, so nothing can be played without permission. */
const outline = (ls: Lesson[]) =>
  ls.map((l) => ({ id: l.id, title: l.title, description: l.description, position: l.position, durationSeconds: l.durationSeconds, preview: l.preview, hasVideo: l.videoStatus === 'ready' }));

function courseLessons(courseId: number) {
  return db.select().from(lessons).where(eq(lessons.courseId, courseId)).orderBy(asc(lessons.position), asc(lessons.id)).all();
}

function summaries(rows: { c: Course; g: { name: string; slug: string } }[]) {
  const ids = rows.map((r) => r.c.id);
  const stats = ids.length
    ? db
        .select({ courseId: lessons.courseId, n: count(), seconds: sql<number>`coalesce(sum(${lessons.durationSeconds}), 0)` })
        .from(lessons)
        .where(inArray(lessons.courseId, ids))
        .groupBy(lessons.courseId)
        .all()
    : [];
  const students = ids.length
    ? db.select({ courseId: enrolments.courseId, n: count() }).from(enrolments).where(and(inArray(enrolments.courseId, ids), eq(enrolments.status, 'active'))).groupBy(enrolments.courseId).all()
    : [];
  return rows.map(({ c, g }) => {
    const { reviewNote: _n, ...rest } = c;
    const s = stats.find((x) => x.courseId === c.id);
    return { ...rest, teacher: g, lessonCount: s?.n ?? 0, totalSeconds: s?.seconds ?? 0, students: students.find((x) => x.courseId === c.id)?.n ?? 0 };
  });
}

const teacherOf = (c: Course) => db.select({ name: galleries.name, slug: galleries.slug, ownerId: galleries.ownerId, bio: galleries.bio, location: galleries.location }).from(galleries).where(eq(galleries.id, c.galleryId)).get()!;

// ---------- Public ----------

coursesRouter.get('/', (req, res) => {
  const level = z.enum(COURSE_LEVELS).optional().parse(req.query.level || undefined);
  const rows = db
    .select({ c: courses, g: { name: galleries.name, slug: galleries.slug } })
    .from(courses)
    .innerJoin(galleries, eq(galleries.id, courses.galleryId))
    .where(and(eq(courses.status, 'approved'), level ? eq(courses.level, level) : undefined))
    .orderBy(desc(courses.createdAt))
    .all();
  res.json({ courses: summaries(rows), teacherShare: config.courseTeacherShare });
});

// ---------- Student ----------

coursesRouter.get('/enrolments/mine', requireAuth, (req, res) => {
  const rows = db
    .select({ e: enrolments, c: courses, g: { name: galleries.name, slug: galleries.slug } })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(galleries, eq(galleries.id, courses.galleryId))
    .where(and(eq(enrolments.studentId, currentUser(req).id), eq(enrolments.status, 'active')))
    .orderBy(desc(enrolments.createdAt))
    .all();
  const list = summaries(rows.map((r) => ({ c: r.c, g: r.g })));
  res.json({ courses: list.map((c, i) => ({ ...c, enrolledAt: rows[i].e.createdAt, reference: rows[i].e.reference })) });
});

coursesRouter.post('/enrolments/:id/sync', requireAuth, async (req, res) => {
  const e = db.select().from(enrolments).where(eq(enrolments.id, Number(req.params.id))).get();
  if (!e || e.studentId !== currentUser(req).id) throw notFound('Enrolment not found');
  await syncCoursePayment(e);
  res.json({ status: db.select({ s: enrolments.status }).from(enrolments).where(eq(enrolments.id, e.id)).get()!.s });
});

// ---------- Teacher (sellers with a gallery) ----------

const teach = Router();
teach.use(requirePermission('listing:manage'));

function myGallery(userId: number) {
  const g = db.select().from(galleries).where(eq(galleries.ownerId, userId)).get();
  if (!g) throw notFound('Set up your gallery first');
  return g;
}
function myCourse(req: Parameters<typeof currentUser>[0], id: unknown) {
  const g = myGallery(currentUser(req).id);
  const c = db.select().from(courses).where(eq(courses.id, Number(id))).get();
  if (!c || c.galleryId !== g.id) throw notFound('Course not found');
  return c;
}
function myLesson(req: Parameters<typeof currentUser>[0]) {
  const l = db.select().from(lessons).where(eq(lessons.id, Number(req.params.lessonId))).get();
  if (!l) throw notFound('Lesson not found');
  return { lesson: l, course: myCourse(req, l.courseId) };
}

/** The teacher's courses with lessons, and sales and earnings. */
teach.get('/', (req, res) => {
  const g = myGallery(currentUser(req).id);
  const cs = db.select().from(courses).where(eq(courses.galleryId, g.id)).orderBy(desc(courses.updatedAt)).all();
  const ids = cs.map((c) => c.id);
  const sales = ids.length
    ? db
        .select({ e: enrolments, student: users.name, courseTitle: courses.title })
        .from(enrolments)
        .innerJoin(users, eq(users.id, enrolments.studentId))
        .innerJoin(courses, eq(courses.id, enrolments.courseId))
        .where(and(inArray(enrolments.courseId, ids), inArray(enrolments.status, ['active', 'refunded'])))
        .orderBy(desc(enrolments.createdAt))
        .all()
    : [];
  const active = sales.filter((s) => s.e.status === 'active');
  const sum = (xs: typeof sales) => xs.reduce((t, s) => t + s.e.teacherShareCents, 0);
  res.json({
    videoEnabled: videoEnabled(),
    teacherShare: config.courseTeacherShare,
    payoutDays: config.coursePayoutDays,
    courses: cs.map((c) => ({ ...c, lessons: courseLessons(c.id), students: active.filter((s) => s.e.courseId === c.id).length })),
    earnings: {
      sold: active.length,
      grossCents: active.reduce((t, s) => t + s.e.priceCents, 0),
      shareCents: sum(active),
      paidCents: sum(active.filter((s) => s.e.stripeTransferId)),
      pendingCents: sum(active.filter((s) => !s.e.stripeTransferId)),
    },
    sales: sales.map((s) => ({
      id: s.e.id,
      reference: s.e.reference,
      course: s.courseTitle,
      student: s.student.split(' ')[0],
      priceCents: s.e.priceCents,
      shareCents: s.e.teacherShareCents,
      status: s.e.status,
      paid: !!s.e.stripeTransferId,
      createdAt: s.e.createdAt,
    })),
  });
});

const courseSchema = z.object({
  title: z.string().trim().min(4).max(120),
  subtitle: z.string().trim().max(200).default(''),
  description: z.string().trim().max(6000).default(''),
  level: z.enum(COURSE_LEVELS).default('all'),
  priceCents: z.number().int().min(0).max(100_000),
  coverUrl: z.string().startsWith('/uploads/').nullable().optional(),
  coverThumbUrl: z.string().startsWith('/uploads/').nullable().optional(),
});

/** Creating a first course means accepting the teaching terms in the Seller Agreement. */
teach.post('/', (req, res) => {
  const g = myGallery(currentUser(req).id);
  const body = courseSchema.extend({ acceptTerms: acceptTermsSchema }).parse(req.body);
  const { acceptTerms: _a, ...data } = body;
  const c = db.insert(courses).values({ ...data, galleryId: g.id, slug: `${slugify(data.title)}-${uniqueSuffix()}` }).returning().get();
  audit(req, 'course.create', 'course', c.id, { acceptedPolicies: POLICIES_VERSION });
  res.status(201).json({ course: c });
});

teach.get('/:id', (req, res) => {
  const c = myCourse(req, req.params.id);
  res.json({ course: c, lessons: courseLessons(c.id), videoEnabled: videoEnabled() });
});

teach.patch('/:id', (req, res) => {
  const c = myCourse(req, req.params.id);
  const body = courseSchema.parse(req.body);
  res.json({ course: db.update(courses).set({ ...body, updatedAt: new Date().toISOString() }).where(eq(courses.id, c.id)).returning().get() });
});

teach.post('/:id/submit', (req, res) => {
  const c = myCourse(req, req.params.id);
  const ls = courseLessons(c.id);
  if (!c.coverUrl) throw badRequest('Add a cover image first');
  if (c.description.length < 50) throw badRequest('Describe the course (at least 50 characters)');
  if (!ls.length) throw badRequest('Add at least one lesson');
  if (videoEnabled() && ls.some((l) => l.videoStatus !== 'ready')) throw badRequest('Every lesson needs a finished video before the course can be reviewed');
  const updated = db.update(courses).set({ status: 'pending', reviewNote: null, updatedAt: new Date().toISOString() }).where(eq(courses.id, c.id)).returning().get();
  audit(req, 'course.submit', 'course', c.id);
  res.json({ course: updated });
});

/** Takes a course off sale. Students already enrolled keep their access. */
teach.post('/:id/unpublish', (req, res) => {
  const c = myCourse(req, req.params.id);
  res.json({ course: db.update(courses).set({ status: 'unpublished', updatedAt: new Date().toISOString() }).where(eq(courses.id, c.id)).returning().get() });
});

const lessonSchema = z.object({ title: z.string().trim().min(2).max(140), description: z.string().trim().max(2000).default(''), preview: z.boolean().default(false) });

teach.post('/:id/lessons', (req, res) => {
  const c = myCourse(req, req.params.id);
  const body = lessonSchema.parse(req.body);
  const last = db.select({ p: sql<number>`coalesce(max(${lessons.position}), 0)` }).from(lessons).where(eq(lessons.courseId, c.id)).get()?.p ?? 0;
  res.status(201).json({ lesson: db.insert(lessons).values({ ...body, courseId: c.id, position: last + 1 }).returning().get() });
});

teach.put('/:id/lessons/order', (req, res) => {
  const c = myCourse(req, req.params.id);
  const { ids } = z.object({ ids: z.array(z.number().int()).max(500) }).parse(req.body);
  const own = new Set(courseLessons(c.id).map((l) => l.id));
  if (ids.length !== own.size || ids.some((id) => !own.has(id))) throw badRequest('Send every lesson of this course once');
  db.transaction((tx) => ids.forEach((id, i) => tx.update(lessons).set({ position: i + 1 }).where(eq(lessons.id, id)).run()));
  res.json({ ok: true });
});

teach.patch('/lessons/:lessonId', (req, res) => {
  const { lesson } = myLesson(req);
  const body = lessonSchema.partial().parse(req.body);
  res.json({ lesson: db.update(lessons).set(body).where(eq(lessons.id, lesson.id)).returning().get() });
});

teach.delete('/lessons/:lessonId', async (req, res) => {
  const { lesson } = myLesson(req);
  db.delete(lessons).where(eq(lessons.id, lesson.id)).run();
  if (lesson.videoId) await deleteVideo(lesson.videoId);
  res.json({ ok: true });
});

/** Starts a video upload for a lesson (replacing any earlier video). */
teach.post('/lessons/:lessonId/video', async (req, res) => {
  const { lesson, course } = myLesson(req);
  const up = await createUpload(`${course.title}: ${lesson.title}`);
  const old = lesson.videoId;
  db.update(lessons).set({ videoId: up.videoId, videoStatus: 'uploading', durationSeconds: 0 }).where(eq(lessons.id, lesson.id)).run();
  if (old) await deleteVideo(old);
  res.json(up);
});

/** Checks Bunny for the lesson's processing state. */
teach.post('/lessons/:lessonId/video/refresh', async (req, res) => {
  const { lesson } = myLesson(req);
  if (!lesson.videoId) throw badRequest('This lesson has no video');
  const state = await videoState(lesson.videoId);
  const updated = db.update(lessons).set({ videoStatus: state.status, durationSeconds: state.durationSeconds }).where(eq(lessons.id, lesson.id)).returning().get();
  res.json({ lesson: updated });
});

/** Teacher's preview of their own lesson. */
teach.get('/lessons/:lessonId/play', (req, res) => {
  const { lesson } = myLesson(req);
  if (lesson.videoStatus !== 'ready' || !lesson.videoId) throw badRequest('This video is not ready yet');
  res.json({ url: playerUrl(lesson.videoId) });
});

coursesRouter.use('/teach', teach);

// ---------- Admin ----------

coursesRouter.get('/admin/all', requirePermission('vendor:moderate'), (req, res) => {
  const status = z.enum(['draft', 'pending', 'approved', 'rejected', 'unpublished']).optional().parse(req.query.status || undefined);
  const rows = db
    .select({ c: courses, g: { name: galleries.name, slug: galleries.slug } })
    .from(courses)
    .innerJoin(galleries, eq(galleries.id, courses.galleryId))
    .where(status ? eq(courses.status, status) : undefined)
    .orderBy(desc(courses.updatedAt))
    .all();
  res.json({ courses: summaries(rows).map((c, i) => ({ ...c, reviewNote: rows[i].c.reviewNote })) });
});

coursesRouter.patch('/admin/:id', requirePermission('vendor:moderate'), (req, res) => {
  const body = z.object({ status: z.enum(['approved', 'rejected', 'unpublished']), reviewNote: z.string().trim().max(500).optional() }).parse(req.body);
  const c = db.select().from(courses).where(eq(courses.id, Number(req.params.id))).get();
  if (!c) throw notFound('Course not found');
  const updated = db.update(courses).set({ status: body.status, reviewNote: body.reviewNote ?? null, updatedAt: new Date().toISOString() }).where(eq(courses.id, c.id)).returning().get();
  audit(req, `course.${body.status}`, 'course', c.id, { reviewNote: body.reviewNote });
  res.json({ course: updated });
});

coursesRouter.get('/admin/enrolments', requirePermission('vendor:moderate'), (_req, res) => {
  const rows = db
    .select({ e: enrolments, student: { name: users.name, email: users.email }, course: courses.title })
    .from(enrolments)
    .innerJoin(users, eq(users.id, enrolments.studentId))
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .where(inArray(enrolments.status, ['active', 'refunded']))
    .orderBy(desc(enrolments.createdAt))
    .limit(200)
    .all();
  res.json({ enrolments: rows.map((r) => ({ ...r.e, student: r.student, course: r.course })) });
});

coursesRouter.post('/admin/enrolments/:id/refund', requirePermission('payout:process'), async (req, res) => {
  const e = db.select().from(enrolments).where(eq(enrolments.id, Number(req.params.id))).get();
  if (!e) throw notFound('Enrolment not found');
  await refundEnrolment(e);
  audit(req, 'enrolment.refund', 'enrolment', e.id);
  res.json({ ok: true });
});

// ---------- Public by slug (registered last) ----------

coursesRouter.get('/:slug', (req, res) => {
  const c = db.select().from(courses).where(eq(courses.slug, req.params.slug)).get();
  if (!c) throw notFound('Course not found');
  const t = teacherOf(c);
  const user = req.user;
  const isTeacher = !!user && t.ownerId === user.id;
  const isStaff = can(user?.role, 'vendor:moderate');
  const enrolled = !!user && !!activeEnrolment(c.id, user.id);
  // Unpublished courses stay available to their students.
  if (c.status !== 'approved' && !isTeacher && !isStaff && !enrolled) throw notFound('Course not found');
  const { ownerId: _o, ...teacher } = t;
  const { reviewNote, ...course } = c;
  res.json({
    course: { ...course, ...(isTeacher || isStaff ? { reviewNote } : {}), teacher },
    lessons: outline(courseLessons(c.id)),
    access: { enrolled, isTeacher, isStaff, canWatch: enrolled || isTeacher || isStaff },
    teacherShareCents: teacherShare(c.priceCents),
  });
});

/** Signed player address for a lesson: free previews for everyone, the rest for students. */
coursesRouter.get('/:slug/lessons/:lessonId/play', (req, res) => {
  const c = db.select().from(courses).where(eq(courses.slug, req.params.slug)).get();
  const l = c && db.select().from(lessons).where(and(eq(lessons.id, Number(req.params.lessonId)), eq(lessons.courseId, c.id))).get();
  if (!c || !l) throw notFound('Lesson not found');
  const user = req.user;
  const allowed =
    (l.preview && c.status === 'approved') ||
    (!!user && (!!activeEnrolment(c.id, user.id) || teacherOf(c).ownerId === user.id || can(user.role, 'vendor:moderate')));
  if (!allowed) throw user ? forbidden('Enrol in this course to watch this lesson') : forbidden('Sign in and enrol to watch this lesson');
  if (l.videoStatus !== 'ready' || !l.videoId) throw badRequest('This lesson’s video is not available yet');
  res.json({ url: playerUrl(l.videoId) });
});

coursesRouter.post('/:id/enrol', requireAuth, async (req, res) => {
  const { acceptTerms } = z.object({ acceptTerms: acceptTermsSchema }).parse(req.body);
  void acceptTerms;
  const c = db.select().from(courses).where(eq(courses.id, Number(req.params.id))).get();
  if (!c) throw notFound('Course not found');
  const { enrolment, url } = await startEnrolment(c, currentUser(req).id, origin(req));
  audit(req, 'enrolment.create', 'enrolment', enrolment.id, { courseId: c.id, priceCents: c.priceCents, acceptedPolicies: POLICIES_VERSION, digitalContentConsent: true });
  res.status(201).json({ enrolment, url });
});
