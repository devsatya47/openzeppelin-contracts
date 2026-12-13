/**
 * Learner's Hub money flow.
 *  - A student pays the course price to Curated Art (Stripe Checkout). Free courses enrol directly.
 *  - The teacher's share (COURSE_TEACHER_SHARE, 50%) is transferred to the teacher's Stripe account
 *    COURSE_PAYOUT_DAYS (14) days after the sale, which leaves time for refunds and card disputes.
 *    Curated Art keeps the rest, out of which Stripe's fees are paid.
 */
import crypto from 'node:crypto';
import type Stripe from 'stripe';
import { and, eq, isNotNull, isNull, lte } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import { courses, enrolments, galleries, users } from '../db/schema';
import { badRequest, conflict } from './errors';
import { keyFor, SESSION_MINUTES, siteUrl, stripe } from './payments';
import { nowIso } from './util';

type Course = typeof courses.$inferSelect;
type Enrolment = typeof enrolments.$inferSelect;

export const teacherShare = (priceCents: number) => Math.floor(priceCents * config.courseTeacherShare);
const enrolmentReference = () => `CL-${Date.now().toString(36).toUpperCase()}-${crypto.randomBytes(2).toString('hex').toUpperCase()}`;

export const activeEnrolment = (courseId: number, studentId: number) =>
  db.select().from(enrolments).where(and(eq(enrolments.courseId, courseId), eq(enrolments.studentId, studentId), eq(enrolments.status, 'active'))).get();

/** Starts an enrolment and returns where to pay, or null when access is immediate (free course or demo mode). */
export async function startEnrolment(course: Course, studentId: number, origin: string) {
  if (course.status !== 'approved') throw badRequest('This course is not open for enrolment');
  const gallery = db.select({ ownerId: galleries.ownerId }).from(galleries).where(eq(galleries.id, course.galleryId)).get()!;
  if (gallery.ownerId === studentId) throw badRequest('This is your own course');
  if (activeEnrolment(course.id, studentId)) throw conflict('You are already enrolled in this course');

  const s = stripe();
  const immediate = course.priceCents === 0 || !s;
  // Reuse a payment page that is still open, so a student can never pay twice.
  const open = db
    .select()
    .from(enrolments)
    .where(and(eq(enrolments.courseId, course.id), eq(enrolments.studentId, studentId), eq(enrolments.status, 'pending_payment')))
    .get();
  if (open && s && open.stripeSessionId) {
    const session = await s.checkout.sessions.retrieve(open.stripeSessionId);
    if (session.status === 'complete') {
      await recordCoursePayment(session);
      throw conflict('Your payment has just gone through. Refresh the page to start learning.');
    }
    if (session.status === 'open' && session.url) return { enrolment: open, url: session.url };
    db.update(enrolments).set({ status: 'expired' }).where(eq(enrolments.id, open.id)).run();
  }

  const enrolment = db
    .insert(enrolments)
    .values({
      reference: enrolmentReference(),
      courseId: course.id,
      studentId,
      priceCents: course.priceCents,
      teacherShareCents: teacherShare(course.priceCents),
      currency: course.currency,
      status: immediate ? 'active' : 'pending_payment',
      paidAt: immediate ? nowIso() : null,
    })
    .returning()
    .get();
  if (immediate) return { enrolment, url: null };

  const student = db.select({ email: users.email }).from(users).where(eq(users.id, studentId)).get()!;
  const base = siteUrl(origin);
  const expiresAt = Math.floor(Date.now() / 1000) + SESSION_MINUTES * 60;
  const params: Stripe.Checkout.SessionCreateParams = {
    mode: 'payment',
    allowed_payment_method_types: ['card', 'link'],
    customer_email: student.email,
    client_reference_id: `course-${enrolment.id}`,
    line_items: [{ quantity: 1, price_data: { currency: course.currency.toLowerCase(), unit_amount: course.priceCents, product_data: { name: `Online course: ${course.title}` } } }],
    payment_intent_data: {
      transfer_group: enrolment.reference,
      description: `Curated Art course ${enrolment.reference}`,
      metadata: { kind: 'course_enrolment', enrolmentId: String(enrolment.id) },
    },
    metadata: { kind: 'course_enrolment', enrolmentId: String(enrolment.id), reference: enrolment.reference },
    expires_at: expiresAt,
    success_url: `${base}/learn/${course.slug}?enrolled=${enrolment.id}`,
    cancel_url: `${base}/learn/${course.slug}`,
  };
  const session = await s!.checkout.sessions.create(params, { idempotencyKey: keyFor(`course-${enrolment.id}`, params) });
  db.update(enrolments)
    .set({ stripeSessionId: session.id, paymentExpiresAt: new Date((expiresAt + 60) * 1000).toISOString() })
    .where(eq(enrolments.id, enrolment.id))
    .run();
  return { enrolment, url: session.url! };
}

/** Applies a paid course checkout. Safe to call more than once. */
export async function recordCoursePayment(session: Stripe.Checkout.Session) {
  if (session.payment_status !== 'paid') return;
  const e = db.select().from(enrolments).where(eq(enrolments.id, Number(session.metadata?.enrolmentId))).get();
  if (!e || e.stripePaymentIntentId) return;
  const pi = typeof session.payment_intent === 'string' ? session.payment_intent : session.payment_intent?.id ?? null;
  let chargeId: string | null = null;
  if (pi) chargeId = (await stripe()!.charges.list({ payment_intent: pi, limit: 1 })).data[0]?.id ?? null;
  db.update(enrolments)
    .set({ status: 'active', stripeSessionId: session.id, stripePaymentIntentId: pi, stripeChargeId: chargeId, paidAt: nowIso() })
    .where(eq(enrolments.id, e.id))
    .run();
}

export async function syncCoursePayment(e: Enrolment) {
  const s = stripe();
  if (!s || !e.stripeSessionId || e.status !== 'pending_payment') return;
  const session = await s.checkout.sessions.retrieve(e.stripeSessionId);
  if (session.status === 'complete') await recordCoursePayment(session);
}

/** Admin refund, possible until the teacher's share has been paid out. */
export async function refundEnrolment(e: Enrolment) {
  if (e.status !== 'active') throw badRequest('Only active enrolments can be refunded');
  if (e.stripeTransferId) throw badRequest('The teacher has already been paid for this sale. Refund it from the Stripe dashboard and recover the share from the teacher.');
  const s = stripe();
  if (s && e.stripePaymentIntentId && !e.stripeRefundId) {
    const params = { payment_intent: e.stripePaymentIntentId, metadata: { kind: 'course_enrolment', enrolmentId: String(e.id) } };
    const refund = await s.refunds.create(params, { idempotencyKey: keyFor(`course-refund-${e.id}`, params) });
    db.update(enrolments).set({ stripeRefundId: refund.id }).where(eq(enrolments.id, e.id)).run();
  }
  db.update(enrolments).set({ status: 'refunded' }).where(eq(enrolments.id, e.id)).run();
}

/** Pays teachers their share of sales older than the holding period. Runs hourly and on demand. */
export async function settleCourseEarnings() {
  const s = stripe();
  if (!s) return 0;
  const cutoff = new Date(Date.now() - config.coursePayoutDays * 86_400_000).toISOString();
  const due = db
    .select({ e: enrolments, g: galleries, c: { title: courses.title } })
    .from(enrolments)
    .innerJoin(courses, eq(courses.id, enrolments.courseId))
    .innerJoin(galleries, eq(galleries.id, courses.galleryId))
    .where(and(eq(enrolments.status, 'active'), isNotNull(enrolments.stripeChargeId), isNull(enrolments.stripeTransferId), lte(enrolments.paidAt, cutoff)))
    .all();
  let sent = 0;
  for (const { e, g, c } of due) {
    if (!g.stripeAccountId || !g.stripePayoutsEnabled || e.teacherShareCents <= 0) continue;
    try {
      // Send the share in the currency the payment settled in, at the rate Stripe used.
      const charge = await s.charges.retrieve(e.stripeChargeId!, { expand: ['balance_transaction'] });
      const bt = charge.balance_transaction as Stripe.BalanceTransaction | null;
      const amount = bt?.exchange_rate ? Math.floor(e.teacherShareCents * bt.exchange_rate) : e.teacherShareCents;
      const params = {
        amount,
        currency: bt?.currency ?? e.currency.toLowerCase(),
        destination: g.stripeAccountId,
        source_transaction: e.stripeChargeId!,
        transfer_group: e.reference,
        description: `Course sale ${e.reference}: ${c.title}`,
        metadata: { kind: 'course_enrolment', enrolmentId: String(e.id) },
      };
      const transfer = await s.transfers.create(params, { idempotencyKey: keyFor(`course-transfer-${e.id}`, params) });
      db.update(enrolments).set({ stripeTransferId: transfer.id }).where(eq(enrolments.id, e.id)).run();
      sent++;
    } catch (err) {
      console.error(`Course transfer for enrolment ${e.id} failed`, err);
    }
  }
  return sent;
}
