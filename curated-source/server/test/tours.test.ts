import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'curated-tours-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';

const { db } = await import('../db/client');
const { runMigrations } = await import('../db/migrate');
const { createApp } = await import('../app');
const { users } = await import('../db/schema');
const { hashPassword } = await import('../lib/auth');
const { setStripeClient } = await import('../lib/payments');
const { default: Stripe } = await import('stripe');

let server: Server;
let base = '';
async function api(method: string, url: string, body?: unknown, token?: string) {
  const res = await fetch(base + '/api' + url, {
    method,
    headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(body ? { 'content-type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}
const register = async (name: string, email: string) => (await api('POST', '/auth/register', { name, email, password: 'Password#1', country: 'GB' })).body.token as string;
const login = async (email: string) => (await api('POST', '/auth/login', { email, password: 'Password#1' })).body.token as string;
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const photo = { kind: 'image', url: '/uploads/a.webp', thumbUrl: '/uploads/a-t.webp', width: 10, height: 10 };
const tourBody = (extra: object = {}) => ({
  title: 'Monsoon Sketching in Kerala',
  city: 'Kochi',
  country: 'IN',
  startDate: inDays(60),
  endDate: inDays(67),
  priceCents: 100_000,
  seats: 3,
  summary: 'Paint the backwaters with a master watercolourist.',
  included: 'Hotel, all meals, local transport, materials',
  terms: 'Balance paid on arrival. Cancellations 30 days before: full refund of the balance.',
  media: [photo],
  submit: true,
  includesStayMealsLogistics: true,
  ...extra,
});

before(async () => {
  runMigrations(db);
  db.insert(users).values({ email: 'mod@t.io', name: 'Mod', role: 'subadmin', passwordHash: await hashPassword('Password#1') }).run();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('painting tours: organiser agreement, approval, pricing, booking, seats, confirm/decline', async () => {
  const org = await register('Asha Organiser', 'asha@t.io');
  const mod = await login('mod@t.io');
  assert.equal((await api('POST', '/tours/manage', tourBody(), org)).status, 403, 'must accept the agreement first');
  const profile = { name: 'Asha Art Journeys', phone: '+91 98765 43210', country: 'IN' };
  assert.equal((await api('POST', '/tours/organiser', profile, org)).status, 400, 'agreement must be ticked');
  assert.equal((await api('POST', '/tours/organiser', { ...profile, acceptAgreement: true }, org)).status, 201);

  assert.equal((await api('POST', '/tours/manage', tourBody({ startDate: inDays(-1) }), org)).status, 400, 'future dates only');
  assert.equal((await api('POST', '/tours/manage', tourBody({ includesStayMealsLogistics: false }), org)).status, 400, 'must confirm stay, meals, logistics');
  const tour = (await api('POST', '/tours/manage', tourBody(), org)).body.tour;
  assert.equal(tour.status, 'pending');
  assert.equal((await api('GET', '/tours')).body.tours.length, 0, 'not public until approved');
  assert.equal((await api('PATCH', `/tours/admin/${tour.id}`, { status: 'approved' }, mod)).status, 200);

  // Full price shown = organiser price + 15%; booking costs only the 15%.
  const listed = (await api('GET', '/tours')).body.tours[0];
  assert.deepEqual([listed.organiserPriceCents, listed.feeCents, listed.totalCents, listed.seatsLeft], [100_000, 15_000, 115_000, 3]);
  assert.equal(listed.organiser.name, 'Asha Art Journeys');
  assert.equal(listed.reviewNote, undefined);

  // Demo mode (no Stripe): the request goes straight to the organiser.
  const p1 = await register('Priya Painter', 'priya@t.io');
  const p2 = await register('Tom Traveller', 'tom@t.io');
  const book = (token: string, seats: number, extra: object = {}) => api('POST', `/tours/${tour.id}/book`, { seats, phone: '+44 7700 900123', acceptTerms: true, ...extra }, token);
  assert.equal((await book(org, 1)).status, 400, 'organisers cannot book their own tour');
  assert.equal((await api('POST', `/tours/${tour.id}/book`, { seats: 1, phone: '+44 7700 900123' }, p1)).status, 400, 'terms must be accepted');
  const b1 = (await book(p1, 2)).body.booking;
  assert.deepEqual([b1.status, b1.feeCents, b1.tourPriceCents], ['requested', 30_000, 200_000]);
  assert.equal((await book(p2, 2)).status, 409, 'only 1 place left');
  const b2 = (await book(p2, 1)).body.booking;
  assert.equal((await api('GET', `/tours/${tour.slug}`)).body.tour.seatsLeft, 0);

  // Organiser sees both, with contact details; participant sees the organiser's contact once paid.
  const dash = (await api('GET', '/tours/organiser', undefined, org)).body;
  assert.equal(dash.bookings.length, 2);
  assert.equal(dash.bookings.find((b: any) => b.id === b1.id).participant.email, 'priya@t.io');
  const mine = (await api('GET', '/tours/bookings', undefined, p1)).body.bookings[0];
  assert.equal(mine.organiser.phone, '+91 98765 43210');

  assert.equal((await api('POST', `/tours/manage/bookings/${b1.id}/confirm`, {}, p2)).status, 403, 'only the organiser');
  assert.equal((await api('POST', `/tours/manage/bookings/${b1.id}/confirm`, {}, org)).status, 200);
  assert.equal((await api('POST', `/tours/bookings/${b1.id}/cancel`, {}, p1)).status, 400, 'confirmed bookings are changed with the organiser');
  assert.equal((await api('POST', `/tours/manage/bookings/${b2.id}/decline`, {}, org)).status, 200);
  assert.equal((await api('GET', `/tours/${tour.slug}`)).body.tour.seatsLeft, 1, 'declined places are freed');

  // With bookings, dates and price are locked.
  assert.equal((await api('PATCH', `/tours/manage/${tour.id}`, tourBody({ priceCents: 90_000 }), org)).status, 400);
});

test('painting tours with Stripe: pay the 15% online, webhook, refunds on decline, cancel and tour cancellation', async () => {
  const calls = { sessions: [] as any[], refunds: [] as any[], expired: [] as string[] };
  const sessions = new Map<string, any>();
  let n = 0;
  setStripeClient({
    checkout: {
      sessions: {
        create: async (p: any) => {
          const id = `cs_t${++n}`;
          const s = { id, url: `https://checkout.stripe.test/${id}`, status: 'open', payment_status: 'unpaid', payment_intent: null, metadata: p.metadata };
          sessions.set(id, s);
          calls.sessions.push(p);
          return s;
        },
        retrieve: async (id: string) => sessions.get(id),
        expire: async (id: string) => (calls.expired.push(id), Object.assign(sessions.get(id), { status: 'expired' })),
      },
    },
    refunds: { create: async (p: any) => (calls.refunds.push(p), { id: `re_${++n}` }) },
    webhooks: new Stripe('sk_test_unused').webhooks,
  } as any);
  try {
    const org = await login('asha@t.io');
    const mod = await login('mod@t.io');
    const tour = (await api('POST', '/tours/manage', tourBody({ title: 'Rajasthan Light', seats: 5 }), org)).body.tour;
    await api('PATCH', `/tours/admin/${tour.id}`, { status: 'approved' }, mod);
    const pay = (id: string) => Object.assign(sessions.get(id), { status: 'complete', payment_status: 'paid', payment_intent: `pi_${id}` });
    const p1 = await login('priya@t.io');

    // Booking opens Stripe for the fee only: 2 places × $150.
    const r = await api('POST', `/tours/${tour.id}/book`, { seats: 2, phone: '+44 7700 900123', acceptTerms: true }, p1);
    assert.equal(r.status, 201);
    assert.equal(r.body.booking.status, 'pending_payment');
    assert.deepEqual([calls.sessions[0].line_items[0].quantity, calls.sessions[0].line_items[0].price_data.unit_amount], [2, 15_000]);
    assert.equal((await api('GET', `/tours/${tour.slug}`)).body.tour.seatsLeft, 3, 'places held while paying');

    // Paid: Stripe's signed webhook moves it to "requested".
    const sid = r.body.url.split('/').pop();
    const payload = JSON.stringify({ id: 'evt_t1', object: 'event', type: 'checkout.session.completed', data: { object: pay(sid) } });
    const sig = new Stripe('sk_test_unused').webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' });
    const hook = await fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sig }, body: payload });
    assert.equal(hook.status, 200);
    const b1 = (await api('GET', '/tours/bookings', undefined, p1)).body.bookings.find((b: any) => b.tourId === tour.id);
    assert.equal(b1.status, 'requested');

    // Participant cancels before confirmation: fee refunded.
    assert.equal((await api('POST', `/tours/bookings/${b1.id}/cancel`, {}, p1)).status, 200);
    assert.equal(calls.refunds[0].payment_intent, `pi_${sid}`);

    // Paid via return visit (no webhook), then the organiser declines: refunded.
    const r2 = await api('POST', `/tours/${tour.id}/book`, { seats: 1, phone: '+44 7700 900123', acceptTerms: true }, p1);
    pay(r2.body.url.split('/').pop());
    assert.equal((await api('POST', `/tours/bookings/${r2.body.booking.id}/sync`, {}, p1)).body.status, 'requested');
    await api('POST', `/tours/manage/bookings/${r2.body.booking.id}/decline`, {}, org);
    assert.equal(calls.refunds.length, 2);

    // Left unpaid, then cancelled: the payment page is closed.
    const r3 = await api('POST', `/tours/${tour.id}/book`, { seats: 1, phone: '+44 7700 900123', acceptTerms: true }, p1);
    assert.equal((await api('POST', `/tours/bookings/${r3.body.booking.id}/cancel`, {}, p1)).status, 200);
    assert.deepEqual(calls.expired, [r3.body.url.split('/').pop()]);

    // Organiser cancels the tour: every paid booking is refunded.
    const r4 = await api('POST', `/tours/${tour.id}/book`, { seats: 1, phone: '+44 7700 900123', acceptTerms: true }, p1);
    pay(r4.body.url.split('/').pop());
    await api('POST', `/tours/bookings/${r4.body.booking.id}/sync`, {}, p1);
    await api('POST', `/tours/manage/bookings/${r4.body.booking.id}/confirm`, {}, org);
    assert.equal((await api('POST', `/tours/manage/${tour.id}/cancel`, {}, org)).body.bookingsCancelled, 1);
    assert.equal(calls.refunds.length, 3);
    assert.equal((await api('GET', `/tours/${tour.slug}`)).status, 404, 'cancelled tours leave the site');
    assert.equal((await api('GET', '/tours/bookings', undefined, p1)).body.bookings.find((b: any) => b.id === r4.body.booking.id).status, 'cancelled');
  } finally {
    setStripeClient(undefined);
  }
});
