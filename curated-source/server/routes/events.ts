import { Router } from 'express';
import multer from 'multer';
import rateLimit from 'express-rate-limit';
import { z } from 'zod';
import { and, asc, desc, eq, gte, like, or } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import { events, EVENT_TYPES, users } from '../db/schema';
import { currentUser, requireAuth, requirePermission } from '../lib/auth';
import { badRequest, notFound } from '../lib/errors';
import { storeMedia } from '../lib/images';
import { audit } from '../lib/audit';
import { slugify, uniqueSuffix } from '../lib/util';

export const eventsRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 12 } });
const today = () => new Date().toISOString().slice(0, 10);
// Anyone signed in can submit, so keep submissions and uploads to a sensible pace per network.
const submitLimiter = rateLimit({ windowMs: 60 * 60_000, limit: config.isProd ? 20 : 1000, standardHeaders: true, legacyHeaders: false, message: { error: 'Too many submissions. Please try again later.' } });

type EventRow = typeof events.$inferSelect;
const publicEvent = ({ reviewNote: _n, submittedById: _s, ...e }: EventRow) => e;

/** Upcoming and current events, soonest first. Filters: country, type, q (text). */
eventsRouter.get('/', (req, res) => {
  const q = z
    .object({ country: z.string().length(2).toUpperCase().optional(), type: z.enum(EVENT_TYPES).optional(), q: z.string().trim().max(80).optional() })
    .parse({ country: req.query.country || undefined, type: req.query.type || undefined, q: req.query.q || undefined });
  const rows = db
    .select()
    .from(events)
    .where(
      and(
        eq(events.status, 'approved'),
        gte(events.endDate, today()),
        q.country ? eq(events.country, q.country) : undefined,
        q.type ? eq(events.type, q.type) : undefined,
        q.q ? or(like(events.title, `%${q.q}%`), like(events.city, `%${q.q}%`), like(events.host, `%${q.q}%`)) : undefined,
      ),
    )
    .orderBy(asc(events.startDate))
    .all();
  const countries = [
    ...new Set(db.select({ c: events.country }).from(events).where(and(eq(events.status, 'approved'), gte(events.endDate, today()))).all().map((r) => r.c)),
  ].sort();
  res.json({ events: rows.map(publicEvent), countries });
});

/** The signed-in user's own submissions, with review status and notes. */
eventsRouter.get('/mine', requireAuth, (req, res) => {
  const rows = db.select().from(events).where(eq(events.submittedById, currentUser(req).id)).orderBy(desc(events.createdAt)).all();
  res.json({ events: rows });
});

eventsRouter.post('/uploads', requireAuth, submitLimiter, upload.array('files', 12), async (req, res) => {
  // One image per event: the first file is used.
  const f = (req.files as Express.Multer.File[] | undefined)?.[0];
  if (!f) throw badRequest('No file received');
  if (!f.mimetype.startsWith('image/')) throw badRequest('Please upload an image');
  res.status(201).json({ media: [await storeMedia(f)] });
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-03-14');
const eventSchema = z
  .object({
    title: z.string().trim().min(4).max(140),
    type: z.enum(EVENT_TYPES),
    host: z.string().trim().max(120).default(''),
    venue: z.string().trim().max(160).default(''),
    city: z.string().trim().min(2).max(80),
    country: z.string().trim().length(2).toUpperCase(),
    startDate: isoDate,
    endDate: isoDate,
    website: z.string().trim().url('Add the official website, starting with https://').max(300).refine((u) => /^https?:\/\//.test(u), 'Use a web address starting with https://'),
    ticketInfo: z.string().trim().max(200).default(''),
    description: z.string().trim().min(30, 'Tell visitors a little about the event (30+ characters)').max(3000),
    imageUrl: z.string().startsWith('/uploads/').nullable().optional(),
    imageThumbUrl: z.string().startsWith('/uploads/').nullable().optional(),
  })
  .refine((e) => e.endDate >= e.startDate, { message: 'The end date must be on or after the start date', path: ['endDate'] })
  .refine((e) => e.endDate >= today(), { message: 'This event has already ended', path: ['endDate'] });

eventsRouter.post('/', requireAuth, submitLimiter, (req, res) => {
  const body = eventSchema.parse(req.body);
  const user = currentUser(req);
  const staff = ['subadmin', 'superadmin'].includes(user.role);
  const e = db
    .insert(events)
    .values({ ...body, submittedById: user.id, slug: `${slugify(body.title)}-${uniqueSuffix()}`, status: staff ? 'approved' : 'pending' })
    .returning()
    .get();
  audit(req, 'event.submit', 'event', e.id, { status: e.status });
  res.status(201).json({ event: e });
});

/** Submitters can correct their own events; a correction is reviewed again. */
eventsRouter.patch('/mine/:id', requireAuth, (req, res) => {
  const user = currentUser(req);
  const e = db.select().from(events).where(eq(events.id, Number(req.params.id))).get();
  if (!e || e.submittedById !== user.id) throw notFound('Event not found');
  const body = eventSchema.parse(req.body);
  const staff = ['subadmin', 'superadmin'].includes(user.role);
  const updated = db
    .update(events)
    .set({ ...body, status: staff ? 'approved' : 'pending', updatedAt: new Date().toISOString() })
    .where(eq(events.id, e.id))
    .returning()
    .get();
  res.json({ event: updated });
});

eventsRouter.delete('/mine/:id', requireAuth, (req, res) => {
  const e = db.select().from(events).where(eq(events.id, Number(req.params.id))).get();
  if (!e || e.submittedById !== currentUser(req).id) throw notFound('Event not found');
  db.delete(events).where(eq(events.id, e.id)).run();
  res.json({ ok: true });
});

// ---------- Admin ----------

eventsRouter.get('/admin/all', requirePermission('vendor:moderate'), (req, res) => {
  const status = z.enum(['pending', 'approved', 'rejected']).optional().parse(req.query.status || undefined);
  const rows = db
    .select({ e: events, by: { name: users.name, email: users.email } })
    .from(events)
    .leftJoin(users, eq(users.id, events.submittedById))
    .where(status ? eq(events.status, status) : undefined)
    .orderBy(asc(events.startDate))
    .all();
  res.json({ events: rows.map((r) => ({ ...r.e, submittedBy: r.by })) });
});

eventsRouter.patch('/admin/:id', requirePermission('vendor:moderate'), (req, res) => {
  const body = z.object({ status: z.enum(['approved', 'rejected']), reviewNote: z.string().trim().max(500).optional() }).parse(req.body);
  const e = db.select().from(events).where(eq(events.id, Number(req.params.id))).get();
  if (!e) throw notFound('Event not found');
  const updated = db.update(events).set({ status: body.status, reviewNote: body.reviewNote ?? null, updatedAt: new Date().toISOString() }).where(eq(events.id, e.id)).returning().get();
  audit(req, `event.${body.status}`, 'event', e.id, { reviewNote: body.reviewNote });
  res.json({ event: updated });
});

eventsRouter.delete('/admin/:id', requirePermission('vendor:moderate'), (req, res) => {
  const e = db.select().from(events).where(eq(events.id, Number(req.params.id))).get();
  if (!e) throw notFound('Event not found');
  db.delete(events).where(eq(events.id, e.id)).run();
  audit(req, 'event.delete', 'event', e.id, { title: e.title });
  res.json({ ok: true });
});

// ---------- Public by slug (registered last) ----------

eventsRouter.get('/:slug', (req, res) => {
  const e = db.select().from(events).where(eq(events.slug, req.params.slug)).get();
  const mine = req.user && e?.submittedById === req.user.id;
  const staff = req.user && ['subadmin', 'superadmin'].includes(req.user.role);
  if (!e || (e.status !== 'approved' && !mine && !staff)) throw notFound('Event not found');
  res.json({ event: mine || staff ? e : publicEvent(e) });
});
