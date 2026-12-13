import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'curated-events-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');

const { db } = await import('../db/client');
const { runMigrations } = await import('../db/migrate');
const { createApp } = await import('../app');
const { users } = await import('../db/schema');
const { hashPassword } = await import('../lib/auth');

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
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
const ev = (extra: object = {}) => ({
  title: 'India Art Fair 2027',
  type: 'fair',
  host: 'India Art Fair',
  venue: 'NSIC Exhibition Grounds',
  city: 'New Delhi',
  country: 'IN',
  startDate: inDays(40),
  endDate: inDays(43),
  website: 'https://indiaartfair.in',
  ticketInfo: 'Tickets from ₹500',
  description: 'South Asia’s leading modern and contemporary art fair, with galleries, talks and performances.',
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

test('events: anyone submits, admin approves, only current events are listed', async () => {
  const user = (await api('POST', '/auth/register', { name: 'Ravi', email: 'ravi@t.io', password: 'Password#1', country: 'IN' })).body.token;
  const mod = (await api('POST', '/auth/login', { email: 'mod@t.io', password: 'Password#1' })).body.token;
  assert.equal((await api('POST', '/events', ev())).status, 401, 'sign-in required');
  assert.equal((await api('POST', '/events', ev({ website: 'javascript:alert(1)' }), user)).status, 400, 'real web addresses only');
  assert.equal((await api('POST', '/events', ev({ endDate: inDays(-2), startDate: inDays(-5) }), user)).status, 400, 'no past events');

  const e = (await api('POST', '/events', ev(), user)).body.event;
  assert.equal(e.status, 'pending');
  assert.equal((await api('GET', '/events')).body.events.length, 0, 'hidden until approved');
  assert.equal((await api('GET', `/events/${e.slug}`)).status, 404);
  assert.equal((await api('GET', `/events/${e.slug}`, undefined, user)).status, 200, 'submitter can preview');
  assert.equal((await api('GET', '/events/mine', undefined, user)).body.events.length, 1);

  assert.equal((await api('PATCH', `/events/admin/${e.id}`, { status: 'approved' }, user)).status, 403);
  assert.equal((await api('PATCH', `/events/admin/${e.id}`, { status: 'approved' }, mod)).status, 200);
  const list = (await api('GET', '/events')).body;
  assert.equal(list.events.length, 1);
  assert.deepEqual(list.countries, ['IN']);
  assert.equal(list.events[0].submittedById, undefined, 'submitter not exposed');
  assert.equal((await api('GET', '/events?country=FR')).body.events.length, 0);
  assert.equal((await api('GET', '/events?q=delhi')).body.events.length, 1);
  assert.equal((await api('GET', '/events?type=biennale')).body.events.length, 0);

  // A correction goes back for review; staff submissions are published straight away.
  await api('PATCH', `/events/mine/${e.id}`, ev({ venue: 'Okhla' }), user);
  assert.equal((await api('GET', '/events')).body.events.length, 0);
  assert.equal((await api('POST', '/events', ev({ title: 'Kochi-Muziris Biennale', type: 'biennale', city: 'Kochi' }), mod)).body.event.status, 'approved');
  assert.equal((await api('GET', '/events?type=biennale')).body.events.length, 1);
});

test('tours pop-up settings: admins set the image and headline, visitors receive them', async () => {
  const mod = (await api('POST', '/auth/login', { email: 'mod@t.io', password: 'Password#1' })).body.token;
  const user = (await api('POST', '/auth/login', { email: 'ravi@t.io', password: 'Password#1' })).body.token;
  assert.deepEqual((await api('GET', '/config')).body.tourPopup, { enabled: true, headline: 'Paint the world with the masters', imageUrl: null, imageThumbUrl: null });
  const body = { enabled: true, headline: 'Paint the Himalayas', imageUrl: '/uploads/p.webp', imageThumbUrl: '/uploads/p-t.webp' };
  assert.equal((await api('PUT', '/admin/settings/tour-popup', body, user)).status, 403);
  assert.equal((await api('PUT', '/admin/settings/tour-popup', { ...body, imageUrl: 'https://evil.example/x.png' }, mod)).status, 400, 'own uploads only');
  assert.equal((await api('PUT', '/admin/settings/tour-popup', body, mod)).status, 200);
  assert.deepEqual((await api('GET', '/config')).body.tourPopup, body);
  await api('PUT', '/admin/settings/tour-popup', { ...body, enabled: false }, mod);
  assert.equal((await api('GET', '/config')).body.tourPopup.enabled, false);
});
