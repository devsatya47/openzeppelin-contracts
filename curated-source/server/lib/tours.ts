/**
 * Painting tours. The page shows the full price per person: the organiser's price plus Curated Art's
 * booking fee (TOUR_BOOKING_FEE of the organiser's price). Participants book by paying only the fee
 * online; the organiser's price is paid to the organiser at the destination.
 *
 * Booking life cycle: pending_payment → requested (fee paid) → confirmed | declined (fee refunded)
 *                     requested/confirmed → cancelled (by the organiser cancelling the tour: fee refunded)
 *                     pending_payment → expired (payment page closed unpaid)
 */
import crypto from 'node:crypto';
import type Stripe from 'stripe';
import { and, eq, gt, inArray, or, sql } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import { organisers, tourBookings, tours, users, type TourBookingStatus } from '../db/schema';
import { badRequest, conflict } from './errors';
import { keyFor, SESSION_MINUTES, siteUrl, stripe } from './payments';
import { nowIso } from './util';

type Tour = typeof tours.$inferSelect;
type Booking = typeof tourBookings.$inferSelect;

export const tourFee = (cents: number) => Math.round(cents * config.tourBookingFeeRate);
export const bookingReference = () => `CT-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

/** Prices shown to participants, per person. */
export function tourPricing(t: Pick<Tour, 'priceCents'>) {
  const feeCents = tourFee(t.priceCents);
  return { organiserPriceCents: t.priceCents, feeCents, totalCents: t.priceCents + feeCents };
}

/** Seats held: paid requests, confirmed bookings, and payment pages still open. */
export function seatsTaken(tourId: number) {
  const now = nowIso();
  return (
    db
      .select({ n: sql<number>`coalesce(sum(${tourBookings.seats}), 0)` })
      .from(tourBookings)
      .where(
        and(
          eq(tourBookings.tourId, tourId),
          or(
            inArray(tourBookings.status, ['requested', 'confirmed']),
            and(eq(tourBookings.status, 'pending_payment'), gt(tourBookings.paymentExpiresAt, now)),
          ),
        ),
      )
      .get()?.n ?? 0
  );
}

/** Marks unpaid bookings whose payment page has closed as expired, freeing their seats. */
export function expireTourBookings() {
  const now = nowIso();
  db.update(tourBookings)
    .set({ status: 'expired', updatedAt: now })
    .where(and(eq(tourBookings.status, 'pending_payment'), sql`${tourBookings.paymentExpiresAt} <= ${now}`))
    .run();
}

function setStatus(id: number, status: TourBookingStatus, extra: Partial<Booking> = {}) {
  db.update(tourBookings).set({ status, updatedAt: nowIso(), ...extra }).where(eq(tourBookings.id, id)).run();
}

/** Creates a booking and returns where to pay: Stripe's page, or (demo mode) straight to the booking. */
export async function startBooking(tour: Tour, participantId: number, input: { seats: number; phone: string; message: string }, origin: string) {
  expireTourBookings();
  if (tour.status !== 'approved') throw badRequest('This tour is not open for booking');
  if (tour.startDate <= new Date().toISOString().slice(0, 10)) throw badRequest('This tour has already started');
  const organiser = db.select().from(organisers).where(eq(organisers.id, tour.organiserId)).get()!;
  if (organiser.userId === participantId) throw badRequest('You cannot book your own tour');

  const booking = db.transaction((tx) => {
    const left = tour.seats - seatsTaken(tour.id);
    if (input.seats > left) throw conflict(left > 0 ? `Only ${left} place${left === 1 ? '' : 's'} left on this tour` : 'This tour is fully booked');
    const s = stripe();
    return tx
      .insert(tourBookings)
      .values({
        reference: bookingReference(),
        tourId: tour.id,
        participantId,
        seats: input.seats,
        tourPriceCents: tour.priceCents * input.seats,
        feeCents: tourFee(tour.priceCents) * input.seats,
        currency: tour.currency,
        phone: input.phone,
        message: input.message,
        // Demo mode (no Stripe): the booking request goes straight to the organiser.
        status: s ? 'pending_payment' : 'requested',
        paymentExpiresAt: new Date(Date.now() + (SESSION_MINUTES + 1) * 60_000).toISOString(),
        paidAt: s ? null : nowIso(),
      })
      .returning()
      .get();
  });
  if (!stripe()) return { booking, url: null };
  return { booking, url: await tourCheckoutUrl(booking, tour, origin) };
}

async function tourCheckoutUrl(booking: Booking, tour: Tour, origin: string) {
  const s = stripe()!;
  const buyer = db.select({ email: users.email }).from(users).where(eq(users.id, booking.participantId)).get()!;
  const base = siteUrl(origin);
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60;
  const params: Stripe.Checkout.SessionCreateParams = {
    mode: 'payment',
    allowed_payment_method_types: ['card', 'link'],
    customer_email: buyer.email,
    client_reference_id: `tour-${booking.id}`,
    line_items: [
      {
        quantity: booking.seats,
        price_data: {
          currency: booking.currency.toLowerCase(),
          unit_amount: booking.feeCents / booking.seats,
          product_data: {
            name: `Booking fee: ${tour.title}`,
            description: `${tour.city} · ${tour.startDate} to ${tour.endDate}. The rest of the tour price is paid to the organiser at the destination. Booking ${booking.reference}.`,
          },
        },
      },
    ],
    payment_intent_data: { description: `Curated Art tour booking ${booking.reference}`, metadata: { kind: 'tour_booking', bookingId: String(booking.id) } },
    metadata: { kind: 'tour_booking', bookingId: String(booking.id), reference: booking.reference },
    expires_at: expiresAt,
    success_url: `${base}/tours/bookings?paid=${booking.id}`,
    cancel_url: `${base}/tours/${tour.slug}`,
  };
  const session = await s.checkout.sessions.create(params, { idempotencyKey: keyFor(`tour-${booking.id}`, params) });
  db.update(tourBookings)
    .set({ stripeSessionId: session.id, paymentExpiresAt: new Date((expiresAt + 60) * 1000).toISOString() })
    .where(eq(tourBookings.id, booking.id))
    .run();
  return session.url!;
}

/** Applies a paid booking-fee page. Safe to call more than once. */
export async function recordTourPayment(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return;
  const booking = db.select().from(tourBookings).where(eq(tourBookings.id, Number(session.metadata?.bookingId))).get();
  if (!booking || booking.stripePaymentIntentId) return;
  const pi = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
  db.update(tourBookings).set({ stripePaymentIntentId: pi, stripeSessionId: session.id }).where(eq(tourBookings.id, booking.id)).run();
  if (booking.status === 'pending_payment' || booking.status === 'expired') {
    // A payment that beats the expiry still counts if the seats are free; otherwise it is refunded.
    const tour = db.select().from(tours).where(eq(tours.id, booking.tourId)).get()!;
    const free = booking.status === 'pending_payment' || tour.seats - seatsTaken(tour.id) >= booking.seats;
    if (free && tour.status === 'approved') return setStatus(booking.id, 'requested', { paidAt: nowIso() });
    await refundFee({ ...booking, stripePaymentIntentId: pi });
    setStatus(booking.id, 'expired', { paidAt: nowIso() });
  }
}

/** Checks Stripe directly when the participant returns before the webhook arrives. */
export async function syncTourPayment(booking: Booking) {
  const s = stripe();
  if (!s || !booking.stripeSessionId || booking.status !== 'pending_payment') return;
  const session = await s.checkout.sessions.retrieve(booking.stripeSessionId);
  if (session.status === 'complete') await recordTourPayment(session);
}

/** Refunds the booking fee in full (organiser declined or cancelled). */
export async function refundFee(booking: Pick<Booking, 'id' | 'stripePaymentIntentId' | 'stripeRefundId' | 'reference'>) {
  const s = stripe();
  if (!s || !booking.stripePaymentIntentId || booking.stripeRefundId) return;
  const params = { payment_intent: booking.stripePaymentIntentId, metadata: { kind: 'tour_booking', bookingId: String(booking.id), reference: booking.reference } };
  const refund = await s.refunds.create(params, { idempotencyKey: keyFor(`tour-refund-${booking.id}`, params) });
  db.update(tourBookings).set({ stripeRefundId: refund.id }).where(eq(tourBookings.id, booking.id)).run();
}

/** Organiser declines a paid request: the fee goes back to the participant. */
export async function declineBooking(booking: Booking) {
  if (booking.status !== 'requested') throw badRequest('Only new booking requests can be declined');
  await refundFee(booking);
  setStatus(booking.id, 'declined');
}

export function confirmBooking(booking: Booking) {
  if (booking.status !== 'requested') throw badRequest('Only new booking requests can be confirmed');
  setStatus(booking.id, 'confirmed');
}

/** Participant cancels before the organiser has confirmed: the fee is refunded. */
export async function cancelOwnBooking(booking: Booking) {
  if (booking.status === 'pending_payment') {
    const s = stripe();
    if (s && booking.stripeSessionId) {
      const session = await s.checkout.sessions.retrieve(booking.stripeSessionId);
      if (session.status === 'complete') {
        await recordTourPayment(session);
        throw conflict('Your payment has just gone through. Refresh the page and cancel again if you still want to.');
      }
      if (session.status === 'open') await s.checkout.sessions.expire(session.id);
    }
    return setStatus(booking.id, 'cancelled');
  }
  if (booking.status !== 'requested') {
    throw badRequest('This booking has been confirmed by the organiser. Please contact them, or us, to change or cancel it.');
  }
  await refundFee(booking);
  setStatus(booking.id, 'cancelled');
}

/** Organiser cancels the whole tour: every live booking is cancelled and its fee refunded. */
export async function cancelTour(tour: Tour) {
  const live = db.select().from(tourBookings).where(and(eq(tourBookings.tourId, tour.id), inArray(tourBookings.status, ['requested', 'confirmed', 'pending_payment']))).all();
  for (const b of live) {
    if (b.status !== 'pending_payment') await refundFee(b);
    setStatus(b.id, 'cancelled');
  }
  db.update(tours).set({ status: 'cancelled', updatedAt: nowIso() }).where(eq(tours.id, tour.id)).run();
  return live.length;
}
