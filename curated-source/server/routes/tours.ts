import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { and, asc, desc, eq, gte, inArray } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import { organisers, tourBookings, tours, users } from '../db/schema';
import { currentUser, requireAuth, requirePermission } from '../lib/auth';
import { badRequest, forbidden, notFound } from '../lib/errors';
import { storeMedia } from '../lib/images';
import { audit } from '../lib/audit';
import { acceptTermsSchema, POLICIES_VERSION } from '../lib/legal';
import { slugify, uniqueSuffix } from '../lib/util';
import {
  cancelOwnBooking,
  cancelTour,
  confirmBooking,
  declineBooking,
  expireTourBookings,
  seatsTaken,
  startBooking,
  syncTourPayment,
  tourPricing,
} from '../lib/tours';

export const toursRouter = Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: config.maxUploadBytes, files: 12 } });
const today = () => new Date().toISOString().slice(0, 10);
const origin = (req: { protocol: string; get(h: string): string | undefined }) => `${req.protocol}://${req.get('host')}`;

type Tour = typeof tours.$inferSelect;

/** Public view of a tour, with the per-person prices and places left. */
function present(t: Tour, organiser?: { name: string; bio: string; country: string } | null) {
  const { reviewNote: _note, ...rest } = t;
  return { ...rest, ...tourPricing(t), seatsLeft: Math.max(0, t.seats - seatsTaken(t.id)), organiser: organiser ?? null };
}

const organiserOf = (userId: number) => db.select().from(organisers).where(eq(organisers.userId, userId)).get();
function myOrganiser(userId: number) {
  const o = organiserOf(userId);
  if (!o) throw forbidden('Accept the Tour Organiser Agreement first');
  return o;
}

// ---------- Public ----------

/** Upcoming tours open for booking, soonest first. */
toursRouter.get('/', (_req, res) => {
  expireTourBookings();
  const rows = db
    .select({ t: tours, o: { name: organisers.name, bio: organisers.bio, country: organisers.country } })
    .from(tours)
    .innerJoin(organisers, eq(organisers.id, tours.organiserId))
    .where(and(eq(tours.status, 'approved'), gte(tours.startDate, today())))
    .orderBy(asc(tours.startDate))
    .all();
  res.json({ tours: rows.map((r) => present(r.t, r.o)), feeRate: config.tourBookingFeeRate });
});

// ---------- Participant ----------

toursRouter.get('/bookings', requireAuth, (req, res) => {
  const rows = db
    .select({ b: tourBookings, t: { title: tours.title, slug: tours.slug, city: tours.city, country: tours.country, startDate: tours.startDate, endDate: tours.endDate, status: tours.status }, o: { name: organisers.name, phone: organisers.phone, website: organisers.website, email: users.email } })
    .from(tourBookings)
    .innerJoin(tours, eq(tours.id, tourBookings.tourId))
    .innerJoin(organisers, eq(organisers.id, tours.organiserId))
    .innerJoin(users, eq(users.id, organisers.userId))
    .where(eq(tourBookings.participantId, currentUser(req).id))
    .orderBy(desc(tourBookings.createdAt))
    .all();
  // The organiser's contact details are shared once the participant has paid the booking fee.
  res.json({
    bookings: rows.map((r) => ({ ...r.b, tour: r.t, organiser: ['requested', 'confirmed'].includes(r.b.status) ? r.o : { name: r.o.name } })),
  });
});

toursRouter.post('/bookings/:id/sync', requireAuth, async (req, res) => {
  const b = db.select().from(tourBookings).where(eq(tourBookings.id, Number(req.params.id))).get();
  if (!b || b.participantId !== currentUser(req).id) throw notFound('Booking not found');
  await syncTourPayment(b);
  res.json({ status: db.select({ s: tourBookings.status }).from(tourBookings).where(eq(tourBookings.id, b.id)).get()!.s });
});

toursRouter.post('/bookings/:id/cancel', requireAuth, async (req, res) => {
  const b = db.select().from(tourBookings).where(eq(tourBookings.id, Number(req.params.id))).get();
  if (!b || b.participantId !== currentUser(req).id) throw notFound('Booking not found');
  await cancelOwnBooking(b);
  audit(req, 'tour_booking.cancel', 'tour_booking', b.id);
  res.json({ ok: true });
});

// ---------- Organiser ----------

const organiserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  bio: z.string().trim().max(2000).default(''),
  phone: z.string().trim().min(6, 'Add a phone number participants can reach you on').max(40),
  country: z.string().trim().length(2).toUpperCase(),
  website: z.string().trim().url().max(200).optional().or(z.literal('').transform(() => undefined)),
});

/** The organiser's profile, tours and bookings (or null before they have joined). */
toursRouter.get('/organiser', requireAuth, (req, res) => {
  const o = organiserOf(currentUser(req).id);
  if (!o) return void res.json({ organiser: null, tours: [], bookings: [] });
  expireTourBookings();
  const ts = db.select().from(tours).where(eq(tours.organiserId, o.id)).orderBy(desc(tours.startDate)).all();
  const ids = ts.map((t) => t.id);
  const bookings = ids.length
    ? db
        .select({ b: tourBookings, p: { name: users.name, email: users.email, country: users.country } })
        .from(tourBookings)
        .innerJoin(users, eq(users.id, tourBookings.participantId))
        .where(and(inArray(tourBookings.tourId, ids), inArray(tourBookings.status, ['requested', 'confirmed', 'declined', 'cancelled'])))
        .orderBy(desc(tourBookings.createdAt))
        .all()
        .map((r) => ({ ...r.b, participant: r.p, tourTitle: ts.find((t) => t.id === r.b.tourId)!.title }))
    : [];
  res.json({ organiser: o, tours: ts.map((t) => ({ ...t, ...tourPricing(t), seatsLeft: Math.max(0, t.seats - seatsTaken(t.id)) })), bookings });
});

/** Joining as an organiser requires accepting the Tour Organiser Agreement (recorded in the audit log). */
toursRouter.post('/organiser', requireAuth, (req, res) => {
  const body = organiserSchema.extend({ acceptAgreement: acceptTermsSchema }).parse(req.body);
  const user = currentUser(req);
  if (organiserOf(user.id)) throw badRequest('You are already a tour organiser');
  const { acceptAgreement: _a, ...profile } = body;
  const o = db.insert(organisers).values({ ...profile, userId: user.id, acceptedPolicies: POLICIES_VERSION }).returning().get();
  audit(req, 'organiser.join', 'organiser', o.id, { acceptedPolicies: POLICIES_VERSION, agreement: 'tour-organiser' });
  res.status(201).json({ organiser: o });
});

toursRouter.patch('/organiser', requireAuth, (req, res) => {
  const o = myOrganiser(currentUser(req).id);
  const body = organiserSchema.partial().parse(req.body);
  res.json({ organiser: db.update(organisers).set(body).where(eq(organisers.id, o.id)).returning().get() });
});

toursRouter.post('/uploads', requireAuth, upload.array('files', 12), async (req, res) => {
  myOrganiser(currentUser(req).id);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw badRequest('No files received');
  if (files.some((f) => !f.mimetype.startsWith('image/'))) throw badRequest('Tours take photos only');
  const media = [];
  for (const f of files) media.push(await storeMedia(f));
  res.status(201).json({ media });
});

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use a date like 2027-03-14');
const tourSchema = z
  .object({
    title: z.string().trim().min(4).max(120),
    city: z.string().trim().min(2).max(80),
    country: z.string().trim().length(2).toUpperCase(),
    startDate: isoDate,
    endDate: isoDate,
    priceCents: z.number().int().min(1000, 'Minimum price is $10').max(config.maxPriceCents),
    seats: z.number().int().min(1).max(200),
    summary: z.string().trim().max(400).default(''),
    itinerary: z.string().trim().max(8000).default(''),
    included: z.string().trim().max(3000).default(''),
    excluded: z.string().trim().max(3000).default(''),
    terms: z.string().trim().min(20, 'Add your cancellation and payment terms').max(4000),
    media: z
      .array(z.object({ kind: z.literal('image'), url: z.string().startsWith('/uploads/'), thumbUrl: z.string().startsWith('/uploads/'), width: z.number().int().nullable(), height: z.number().int().nullable() }))
      .max(12)
      .default([]),
    submit: z.boolean().default(false),
    // Curated Art advertises every tour as including stay, meals and local logistics: organisers confirm it.
    includesStayMealsLogistics: z.boolean().default(false),
  })
  .refine((t) => !t.submit || t.includesStayMealsLogistics, {
    message: 'Confirm that the price includes accommodation, meals and local logistics at the destination',
    path: ['includesStayMealsLogistics'],
  })
  .refine((t) => t.endDate >= t.startDate, { message: 'The end date must be on or after the start date', path: ['endDate'] })
  .refine((t) => t.startDate > today(), { message: 'The tour must start in the future', path: ['startDate'] });

toursRouter.post('/manage', requireAuth, (req, res) => {
  const o = myOrganiser(currentUser(req).id);
  const { submit, includesStayMealsLogistics: _i, ...body } = tourSchema.parse(req.body);
  if (submit && !body.media.length) throw badRequest('Add at least one photo before submitting');
  const t = db
    .insert(tours)
    .values({ ...body, organiserId: o.id, slug: `${slugify(body.title)}-${uniqueSuffix()}`, status: submit ? 'pending' : 'draft' })
    .returning()
    .get();
  audit(req, 'tour.create', 'tour', t.id, { status: t.status });
  res.status(201).json({ tour: t });
});

function myTour(req: Parameters<typeof currentUser>[0]) {
  const o = myOrganiser(currentUser(req).id);
  const t = db.select().from(tours).where(eq(tours.id, Number(req.params.id))).get();
  if (!t || t.organiserId !== o.id) throw notFound('Tour not found');
  return t;
}

toursRouter.get('/manage/:id', requireAuth, (req, res) => void res.json({ tour: myTour(req) }));

/** Editing a published tour sends it back for review; dates and price cannot change once people have booked. */
toursRouter.patch('/manage/:id', requireAuth, (req, res) => {
  const t = myTour(req);
  if (t.status === 'cancelled') throw badRequest('This tour has been cancelled');
  const { submit, includesStayMealsLogistics: _i, ...body } = tourSchema.parse(req.body);
  const booked = seatsTaken(t.id) > 0;
  if (booked && (body.startDate !== t.startDate || body.endDate !== t.endDate || body.priceCents !== t.priceCents || body.city !== t.city)) {
    throw badRequest('People have booked this tour, so its dates, place and price cannot change. Cancel the tour instead if it cannot go ahead as listed.');
  }
  if (booked && body.seats < seatsTaken(t.id)) throw badRequest('You cannot offer fewer places than are already booked');
  if (submit && !body.media.length) throw badRequest('Add at least one photo before submitting');
  const status = submit ? (t.status === 'approved' && booked ? 'approved' : 'pending') : t.status === 'approved' ? 'pending' : 'draft';
  const updated = db.update(tours).set({ ...body, status, updatedAt: new Date().toISOString() }).where(eq(tours.id, t.id)).returning().get();
  audit(req, 'tour.update', 'tour', t.id, { status });
  res.json({ tour: updated });
});

toursRouter.post('/manage/:id/cancel', requireAuth, async (req, res) => {
  const t = myTour(req);
  if (t.status === 'cancelled') throw badRequest('Already cancelled');
  const affected = await cancelTour(t);
  audit(req, 'tour.cancel', 'tour', t.id, { bookingsCancelled: affected });
  res.json({ ok: true, bookingsCancelled: affected });
});

function organiserBooking(req: Parameters<typeof currentUser>[0]) {
  const o = myOrganiser(currentUser(req).id);
  const row = db
    .select({ b: tourBookings, organiserId: tours.organiserId })
    .from(tourBookings)
    .innerJoin(tours, eq(tours.id, tourBookings.tourId))
    .where(eq(tourBookings.id, Number(req.params.id)))
    .get();
  if (!row || row.organiserId !== o.id) throw notFound('Booking not found');
  return row.b;
}

toursRouter.post('/manage/bookings/:id/confirm', requireAuth, (req, res) => {
  const b = organiserBooking(req);
  confirmBooking(b);
  audit(req, 'tour_booking.confirm', 'tour_booking', b.id);
  res.json({ ok: true });
});

toursRouter.post('/manage/bookings/:id/decline', requireAuth, async (req, res) => {
  const b = organiserBooking(req);
  await declineBooking(b);
  audit(req, 'tour_booking.decline', 'tour_booking', b.id);
  res.json({ ok: true });
});

// ---------- Admin ----------

toursRouter.get('/admin/all', requirePermission('vendor:moderate'), (req, res) => {
  const status = z.enum(['pending', 'approved', 'rejected', 'cancelled', 'draft']).optional().parse(req.query.status || undefined);
  const rows = db
    .select({ t: tours, o: { name: organisers.name, phone: organisers.phone, country: organisers.country, email: users.email } })
    .from(tours)
    .innerJoin(organisers, eq(organisers.id, tours.organiserId))
    .innerJoin(users, eq(users.id, organisers.userId))
    .where(status ? eq(tours.status, status) : undefined)
    .orderBy(desc(tours.updatedAt))
    .all();
  res.json({ tours: rows.map((r) => ({ ...r.t, ...tourPricing(r.t), seatsLeft: Math.max(0, r.t.seats - seatsTaken(r.t.id)), organiser: r.o })) });
});

toursRouter.patch('/admin/:id', requirePermission('vendor:moderate'), (req, res) => {
  const body = z.object({ status: z.enum(['approved', 'rejected']), reviewNote: z.string().trim().max(500).optional() }).parse(req.body);
  const t = db.select().from(tours).where(eq(tours.id, Number(req.params.id))).get();
  if (!t) throw notFound('Tour not found');
  const updated = db.update(tours).set({ status: body.status, reviewNote: body.reviewNote ?? null, updatedAt: new Date().toISOString() }).where(eq(tours.id, t.id)).returning().get();
  audit(req, `tour.${body.status}`, 'tour', t.id, { reviewNote: body.reviewNote });
  res.json({ tour: updated });
});

// ---------- Public (by slug; registered last so the paths above win) ----------

toursRouter.get('/:slug', (req, res) => {
  const row = db
    .select({ t: tours, o: { name: organisers.name, bio: organisers.bio, country: organisers.country, userId: organisers.userId } })
    .from(tours)
    .innerJoin(organisers, eq(organisers.id, tours.organiserId))
    .where(eq(tours.slug, req.params.slug))
    .get();
  const mine = req.user && row?.o.userId === req.user.id;
  const staff = req.user && ['subadmin', 'superadmin'].includes(req.user.role);
  if (!row || (row.t.status !== 'approved' && !mine && !staff)) throw notFound('Tour not found');
  expireTourBookings();
  const { userId: _u, ...o } = row.o;
  res.json({ tour: present(row.t, o) });
});

toursRouter.post('/:id/book', requirePermission('order:create'), async (req, res) => {
  const body = z
    .object({
      seats: z.number().int().min(1).max(20),
      phone: z.string().trim().min(6, 'Add a phone number the organiser can reach you on').max(40),
      message: z.string().trim().max(1000).default(''),
      acceptTerms: acceptTermsSchema,
    })
    .parse(req.body);
  const t = db.select().from(tours).where(eq(tours.id, Number(req.params.id))).get();
  if (!t) throw notFound('Tour not found');
  const { acceptTerms: _a, ...input } = body;
  const { booking, url } = await startBooking(t, currentUser(req).id, input, origin(req));
  audit(req, 'tour_booking.create', 'tour_booking', booking.id, { tourId: t.id, seats: booking.seats, feeCents: booking.feeCents, acceptedPolicies: POLICIES_VERSION });
  res.status(201).json({ booking, url });
});
