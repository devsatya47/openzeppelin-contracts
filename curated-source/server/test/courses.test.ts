import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'curated-courses-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
process.env.BUNNY_STREAM_LIBRARY_ID = '4242';
process.env.BUNNY_STREAM_API_KEY = 'bunny-api-key';
process.env.BUNNY_STREAM_TOKEN_KEY = 'bunny-token-key';

const { db } = await import('../db/client');
const { runMigrations } = await import('../db/migrate');
const { createApp } = await import('../app');
const { users, galleries, enrolments } = await import('../db/schema');
const { hashPassword } = await import('../lib/auth');
const { setStripeClient } = await import('../lib/payments');
const { setBunnyHttp } = await import('../lib/bunny');
const { settleCourseEarnings } = await import('../lib/courses');
const { eq } = await import('drizzle-orm');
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

// Fake Bunny Stream API: create, status and delete.
const bunnyCalls: string[] = [];
let videoN = 0;
setBunnyHttp((async (url: string, init?: RequestInit) => {
  bunnyCalls.push(`${init?.method ?? 'GET'} ${url}`);
  assert.equal((init?.headers as any).AccessKey, 'bunny-api-key');
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'content-type': 'application/json' } });
  if (init?.method === 'POST') return json({ guid: `vid-${++videoN}` });
  if (init?.method === 'DELETE') return json({ success: true });
  return json({ status: 4, length: 125.4 });
}) as typeof fetch);

before(async () => {
  runMigrations(db);
  db.insert(users).values([
    { email: 'mod@t.io', name: 'Mod', role: 'subadmin', passwordHash: await hashPassword('Password#1') },
    { email: 'boss@t.io', name: 'Boss', role: 'superadmin', passwordHash: await hashPassword('Password#1') },
  ]).run();
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test("learner's hub: teacher builds a course, admin approves, students enrol, 50/50 split paid after 14 days", async () => {
  // Teacher = a seller with a gallery.
  let teacher = await register('Meera Teacher', 'meera@t.io');
  await api('POST', '/vendor/apply', { name: 'Meera Studio', country: 'IN', acceptTerms: true }, teacher);
  teacher = await login('meera@t.io');
  const mod = await login('mod@t.io');
  const boss = await login('boss@t.io');
  const buyerOnly = await register('Sam Student', 'sam@t.io');
  assert.equal((await api('GET', '/learn/teach', undefined, buyerOnly)).status, 403, 'only sellers teach');

  const draft = { title: 'Watercolour Foundations', subtitle: 'From first wash to finished landscape', description: 'A complete beginner course: materials, washes, colour mixing, composition and three finished landscapes.', level: 'beginner', priceCents: 4_900 };
  assert.equal((await api('POST', '/learn/teach', draft, teacher)).status, 400, 'teaching terms must be accepted');
  const course = (await api('POST', '/learn/teach', { ...draft, acceptTerms: true }, teacher)).body.course;
  const l1 = (await api('POST', `/learn/teach/${course.id}/lessons`, { title: 'Materials and first washes', preview: true }, teacher)).body.lesson;
  const l2 = (await api('POST', `/learn/teach/${course.id}/lessons`, { title: 'Wet-in-wet skies' }, teacher)).body.lesson;
  assert.equal((await api('POST', `/learn/teach/${course.id}/submit`, {}, teacher)).status, 400, 'needs a cover');
  await api('PATCH', `/learn/teach/${course.id}`, { ...draft, coverUrl: '/uploads/c.webp', coverThumbUrl: '/uploads/c-t.webp' }, teacher);
  assert.match((await api('POST', `/learn/teach/${course.id}/submit`, {}, teacher)).body.error, /video/, 'every lesson needs a video');

  // Direct-to-Bunny upload: the server returns a signed TUS permission.
  const up = (await api('POST', `/learn/teach/lessons/${l1.id}/video`, {}, teacher)).body;
  const expectSig = crypto.createHash('sha256').update(`4242bunny-api-key${up.upload.headers.AuthorizationExpire}${up.videoId}`).digest('hex');
  assert.equal(up.upload.headers.AuthorizationSignature, expectSig);
  assert.equal(up.upload.endpoint, 'https://video.bunnycdn.com/tusupload');
  await api('POST', `/learn/teach/lessons/${l2.id}/video`, {}, teacher);
  for (const l of [l1, l2]) assert.equal((await api('POST', `/learn/teach/lessons/${l.id}/video/refresh`, {}, teacher)).body.lesson.videoStatus, 'ready');
  // Replacing a video deletes the old one at Bunny.
  await api('POST', `/learn/teach/lessons/${l2.id}/video`, {}, teacher);
  assert.ok(bunnyCalls.some((c) => c.startsWith('DELETE') && c.endsWith('/videos/vid-2')));
  await api('POST', `/learn/teach/lessons/${l2.id}/video/refresh`, {}, teacher);

  assert.equal((await api('POST', `/learn/teach/${course.id}/submit`, {}, teacher)).body.course.status, 'pending');
  assert.equal((await api('GET', '/learn')).body.courses.length, 0, 'not public until approved');
  await api('PATCH', `/learn/admin/${course.id}`, { status: 'approved' }, mod);

  // Public page: outline without video ids; free preview plays for anyone, the rest does not.
  const pub = (await api('GET', `/learn/${course.slug}`)).body;
  assert.equal(pub.lessons.length, 2);
  assert.equal(JSON.stringify(pub).includes('vid-'), false, 'no video ids leak');
  const preview = (await api('GET', `/learn/${course.slug}/lessons/${l1.id}/play`)).body.url;
  assert.match(preview, /^https:\/\/iframe\.mediadelivery\.net\/embed\/4242\/vid-1\?token=[a-f0-9]{64}&expires=\d+/);
  assert.equal((await api('GET', `/learn/${course.slug}/lessons/${l2.id}/play`)).status, 403);
  const listed = (await api('GET', '/learn')).body.courses[0];
  assert.deepEqual([listed.lessonCount, listed.totalSeconds, listed.teacher.name], [2, 250, 'Meera Studio']);

  // Demo mode (no Stripe): enrolment is immediate.
  assert.equal((await api('POST', `/learn/${course.id}/enrol`, { acceptTerms: true }, teacher)).status, 400, 'not your own course');
  assert.equal((await api('POST', `/learn/${course.id}/enrol`, {}, buyerOnly)).status, 400, 'digital-content consent required');
  assert.equal((await api('POST', `/learn/${course.id}/enrol`, { acceptTerms: true }, buyerOnly)).body.enrolment.status, 'active');
  assert.equal((await api('POST', `/learn/${course.id}/enrol`, { acceptTerms: true }, buyerOnly)).status, 409);
  assert.equal((await api('GET', `/learn/${course.slug}/lessons/${l2.id}/play`, undefined, buyerOnly)).status, 200);
  assert.equal((await api('GET', '/learn/enrolments/mine', undefined, buyerOnly)).body.courses.length, 1);
  const t1 = (await api('GET', '/learn/teach', undefined, teacher)).body;
  assert.deepEqual([t1.earnings.sold, t1.earnings.shareCents], [1, 2_450], '50% of $49');

  // With Stripe: pay, webhook, then the teacher's 50% after 14 days, in the settlement currency.
  const calls = { transfers: [] as any[], refunds: [] as any[] };
  const sessions = new Map<string, any>();
  let n = 0;
  setStripeClient({
    checkout: {
      sessions: {
        create: async (p: any) => {
          const s = { id: `cs_c${++n}`, url: `https://checkout.stripe.test/cs_c${n}`, status: 'open', payment_status: 'unpaid', metadata: p.metadata, amount: p.line_items[0].price_data.unit_amount };
          sessions.set(s.id, s);
          return s;
        },
        retrieve: async (id: string) => sessions.get(id),
      },
    },
    charges: { list: async (p: any) => ({ data: [{ id: `ch_${p.payment_intent}` }] }), retrieve: async (id: string) => ({ id, balance_transaction: { currency: 'gbp', exchange_rate: 0.8 } }) },
    transfers: { create: async (p: any) => (calls.transfers.push(p), { id: `tr_${++n}` }) },
    refunds: { create: async (p: any) => (calls.refunds.push(p), { id: `re_${++n}` }) },
    accounts: { retrieve: async () => ({ capabilities: { transfers: 'active' }, payouts_enabled: true, details_submitted: true, requirements: { currently_due: [] } }) },
    webhooks: new Stripe('sk_test_unused').webhooks,
  } as any);
  try {
    const s2 = await register('Lena Learner', 'lena@t.io');
    const r = await api('POST', `/learn/${course.id}/enrol`, { acceptTerms: true }, s2);
    assert.equal(r.body.enrolment.status, 'pending_payment');
    assert.equal((await api('GET', `/learn/${course.slug}/lessons/${l2.id}/play`, undefined, s2)).status, 403, 'not until paid');
    const sid = r.body.url.split('/').pop();
    const session = Object.assign(sessions.get(sid), { status: 'complete', payment_status: 'paid', payment_intent: `pi_${sid}` });
    const payload = JSON.stringify({ id: 'evt_c1', object: 'event', type: 'checkout.session.completed', data: { object: session } });
    const sig = new Stripe('sk_test_unused').webhooks.generateTestHeaderString({ payload, secret: 'whsec_test' });
    assert.equal((await fetch(base + '/api/stripe/webhook', { method: 'POST', headers: { 'content-type': 'application/json', 'stripe-signature': sig }, body: payload })).status, 200);
    assert.equal((await api('GET', `/learn/${course.slug}/lessons/${l2.id}/play`, undefined, s2)).status, 200);

    // Not paid out before the holding period, nor before the teacher has connected Stripe.
    const g = db.select().from(galleries).where(eq(galleries.name, 'Meera Studio')).get()!;
    assert.equal(await settleCourseEarnings(), 0);
    const e2 = db.select().from(enrolments).where(eq(enrolments.stripeSessionId, sid)).get()!;
    db.update(enrolments).set({ paidAt: new Date(Date.now() - 15 * 86_400_000).toISOString() }).where(eq(enrolments.id, e2.id)).run();
    assert.equal(await settleCourseEarnings(), 0, 'teacher has no Stripe account yet');
    db.update(galleries).set({ stripeAccountId: 'acct_meera', stripePayoutsEnabled: true }).where(eq(galleries.id, g.id)).run();
    assert.equal(await settleCourseEarnings(), 1);
    assert.deepEqual([calls.transfers[0].amount, calls.transfers[0].currency, calls.transfers[0].destination, calls.transfers[0].source_transaction], [Math.floor(2_450 * 0.8), 'gbp', 'acct_meera', `ch_pi_${sid}`]);
    assert.equal(await settleCourseEarnings(), 0, 'never paid twice');
    const t2 = (await api('GET', '/learn/teach', undefined, teacher)).body.earnings;
    assert.deepEqual([t2.paidCents, t2.pendingCents], [2_450, 2_450]);
    assert.equal((await api('POST', `/learn/admin/enrolments/${e2.id}/refund`, {}, boss)).status, 400, 'teacher already paid');

    // Refund before payout: access ends.
    const s3 = await register('Omar', 'omar@t.io');
    const r3 = await api('POST', `/learn/${course.id}/enrol`, { acceptTerms: true }, s3);
    Object.assign(sessions.get(r3.body.url.split('/').pop()), { status: 'complete', payment_status: 'paid', payment_intent: 'pi_omar' });
    assert.equal((await api('POST', `/learn/enrolments/${r3.body.enrolment.id}/sync`, {}, s3)).body.status, 'active');
    assert.equal((await api('POST', `/learn/admin/enrolments/${r3.body.enrolment.id}/refund`, {}, mod)).status, 403, 'only the super-admin refunds');
    assert.equal((await api('POST', `/learn/admin/enrolments/${r3.body.enrolment.id}/refund`, {}, boss)).status, 200);
    assert.equal(calls.refunds[0].payment_intent, 'pi_omar');
    assert.equal((await api('GET', `/learn/${course.slug}/lessons/${l2.id}/play`, undefined, s3)).status, 403);

    // Taken off sale: hidden from the public, still available to its students.
    await api('POST', `/learn/teach/${course.id}/unpublish`, {}, teacher);
    assert.equal((await api('GET', `/learn/${course.slug}`)).status, 404);
    assert.equal((await api('GET', `/learn/${course.slug}`, undefined, s2)).body.access.canWatch, true);
  } finally {
    setStripeClient(undefined);
    setBunnyHttp(undefined);
  }
});
