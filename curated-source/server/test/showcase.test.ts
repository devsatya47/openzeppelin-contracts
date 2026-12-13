import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'curated-showcase-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
fs.mkdirSync(process.env.UPLOAD_DIR, { recursive: true });

const { db } = await import('../db/client');
const { runMigrations } = await import('../db/migrate');
const { seedDemo } = await import('../db/demo');
const { createApp } = await import('../app');
const { users, galleries, listings, categories } = await import('../db/schema');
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
const login = async (email: string, password: string) => (await api('POST', '/auth/login', { email, password })).body.token as string;

before(async () => {
  runMigrations(db);
  await seedDemo({ log: () => {} });
  server = createApp().listen(0);
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
after(() => {
  server.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('showcase mode: demo galleries stay visible, nothing is for sale, demo logins locked', async () => {
  const pw = await hashPassword('Real#Password1');
  db.insert(users).values({ email: 'owner@example.com', name: 'Owner', role: 'superadmin', passwordHash: pw }).run();
  const realSeller = db.insert(users).values({ email: 'artist@example.com', name: 'Real Artist', role: 'seller', passwordHash: pw }).returning().get();
  const realGallery = db.insert(galleries).values({ ownerId: realSeller.id, name: 'Real Gallery', slug: 'real-gallery', status: 'approved' }).returning().get();
  const cat = db.select().from(categories).limit(1).get()!;
  db.insert(listings).values({ galleryId: realGallery.id, categoryId: cat.id, title: 'Real Work', slug: 'real-work', artist: 'Real Artist', medium: 'Oil', priceCents: 100_000 }).run();

  const owner = await login('owner@example.com', 'Real#Password1');
  const buyer = await login('buyer@curated-source.com', 'Buyer#2026');
  const before = (await api('GET', '/galleries/atelier-lumiere')).body;
  assert.ok(before.reviews.length > 0, 'demo has invented reviews to hide');

  const r = await api('POST', '/admin/demo/showcase', {}, owner);
  assert.equal(r.status, 200, JSON.stringify(r.body));
  assert.equal(r.body.showcaseGalleries, 4);
  assert.equal((await api('GET', '/admin/demo', undefined, owner)).body.showcaseActive, true);

  // Still visible, clearly marked, with no prices, reviews or Q&A.
  const g = (await api('GET', '/galleries/atelier-lumiere')).body;
  assert.equal(g.gallery.showcase, true);
  assert.deepEqual([g.reviews.length, g.gallery.rating], [0, null]);
  assert.ok(g.listings.length > 0);
  assert.ok(g.listings.every((l: any) => l.priceCents === 0 && l.gallery.showcase));
  const slug = g.listings[0].slug;
  const detail = (await api('GET', `/listings/${slug}`)).body;
  assert.deepEqual([detail.listing.priceCents, detail.listing.gallery.showcase, detail.questions.length, detail.listing.gallery.rating], [0, true, 0, null]);
  assert.ok((await api('GET', '/galleries')).body.galleries.find((x: any) => x.slug === 'atelier-lumiere').showcase);

  // Nothing can be bought, enquired about or asked, and the demo logins are locked.
  const fresh = (await api('POST', '/auth/register', { name: 'New Buyer', email: 'new@example.com', password: 'Password#1', country: 'GB' })).body.token;
  const address = { fullName: 'New Buyer', line1: '1 High St', city: 'London', postalCode: 'N1 1AA', country: 'GB' };
  const id = detail.listing.id;
  assert.equal((await api('POST', '/orders', { listingId: id, shippingAddress: address, acceptTerms: true }, fresh)).status, 400);
  assert.equal((await api('POST', `/listings/${id}/enquiries`, { message: 'What is the price please?' }, fresh)).status, 400);
  assert.equal((await api('POST', `/listings/${id}/questions`, { body: 'Is it framed?' }, fresh)).status, 400);
  for (const [email, pass] of [['buyer@curated-source.com', 'Buyer#2026'], ['lumiere@curated-source.com', 'Seller#2026'], ['moderator@curated-source.com', 'Moderator#2026']]) {
    assert.equal((await api('POST', '/auth/login', { email, password: pass })).status, 401, email);
  }
  assert.equal((await api('GET', '/auth/me', undefined, buyer)).status, 401, 'existing demo sessions end');
  assert.equal((await api('POST', '/auth/forgot-password', { email: 'lumiere@curated-source.com' })).status, 200, 'same reply, but no reset for locked accounts');

  // Real galleries are untouched; removing the showcase later still works.
  const real = (await api('GET', '/listings/real-work')).body.listing;
  assert.deepEqual([real.priceCents, real.gallery.showcase], [100_000, false]);
  assert.equal((await api('POST', '/admin/demo/remove', { confirm: 'REMOVE DEMO' }, owner)).status, 200);
  assert.equal((await api('GET', '/galleries/atelier-lumiere')).status, 404);
});
