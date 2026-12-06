import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'curated-demo-'));
process.env.DATABASE_PATH = path.join(tmp, 'test.db');
process.env.UPLOAD_DIR = path.join(tmp, 'uploads');
fs.mkdirSync(process.env.UPLOAD_DIR, { recursive: true });

const { db } = await import('../db/client');
const { runMigrations } = await import('../db/migrate');
const { seedDemo } = await import('../db/demo');
const { createApp } = await import('../app');
const { users, galleries, listings, orders, categories } = await import('../db/schema');
const { hashPassword } = await import('../lib/auth');
const { eq } = await import('drizzle-orm');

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

test('remove demo content: keeps real accounts and galleries, removes demo ones', async () => {
  // The owner's real admin account, and a real gallery with a work, next to the demo data.
  const pw = await hashPassword('Real#Password1');
  db.insert(users).values({ email: 'owner@example.com', name: 'Owner', role: 'superadmin', passwordHash: pw }).run();
  const realSeller = db.insert(users).values({ email: 'artist@example.com', name: 'Real Artist', role: 'seller', passwordHash: pw }).returning().get();
  const realGallery = db.insert(galleries).values({ ownerId: realSeller.id, name: 'Real Gallery', slug: 'real-gallery', status: 'approved' }).returning().get();
  const cat = db.select().from(categories).limit(1).get()!;
  db.insert(listings).values({ galleryId: realGallery.id, categoryId: cat.id, title: 'Real Work', slug: 'real-work', artist: 'Real Artist', medium: 'Oil', priceCents: 100_000 }).run();

  const demoAdmin = await login('admin@curated-source.com', 'Admin#2026');
  const owner = await login('owner@example.com', 'Real#Password1');
  const moderator = await login('moderator@curated-source.com', 'Moderator#2026');

  // Only the Super-Admin can see or run it; the demo admin itself is refused (public password).
  assert.equal((await api('GET', '/admin/demo', undefined, moderator)).status, 403);
  const plan = (await api('GET', '/admin/demo', undefined, owner)).body;
  assert.equal(plan.present, true);
  assert.equal(plan.users.length, 6, 'demo sellers and buyers');
  assert.equal(plan.galleries.length, 4);
  assert.ok(plan.listingCount > 10 && plan.orderCount > 0);
  assert.deepEqual(plan.staffWithDemoPassword.map((s: any) => s.email).sort(), ['admin@curated-source.com', 'moderator@curated-source.com']);
  assert.equal((await api('POST', '/admin/demo/remove', { confirm: 'REMOVE DEMO' }, demoAdmin)).status, 400, 'own demo password must be changed first');
  assert.equal((await api('POST', '/admin/demo/remove', { confirm: 'yes' }, owner)).status, 400, 'must type REMOVE DEMO');

  const uploadsBefore = fs.readdirSync(process.env.UPLOAD_DIR!).length;
  const done = await api('POST', '/admin/demo/remove', { confirm: 'remove demo' }, owner);
  assert.equal(done.status, 200, JSON.stringify(done.body));
  assert.deepEqual(done.body.suspendedStaff.sort(), ['admin@curated-source.com', 'moderator@curated-source.com']);

  // Demo gone, real kept.
  assert.deepEqual(db.select({ name: galleries.name }).from(galleries).all().map((g) => g.name), ['Real Gallery']);
  assert.deepEqual(db.select({ title: listings.title }).from(listings).all().map((l) => l.title), ['Real Work']);
  assert.equal(db.select().from(orders).all().length, 0);
  assert.ok(db.select().from(categories).all().length > 5, 'categories kept');
  const remaining = db.select({ email: users.email, status: users.status }).from(users).all();
  assert.deepEqual(remaining.map((u) => u.email).sort(), ['admin@curated-source.com', 'artist@example.com', 'moderator@curated-source.com', 'owner@example.com']);
  assert.equal(db.select().from(users).where(eq(users.email, 'moderator@curated-source.com')).get()!.status, 'suspended');
  assert.equal((await api('POST', '/auth/login', { email: 'buyer@curated-source.com', password: 'Buyer#2026' })).status, 401);
  assert.ok(fs.readdirSync(process.env.UPLOAD_DIR!).length < uploadsBefore, 'demo images deleted');
  assert.equal((await api('GET', '/galleries/real-gallery')).status, 200);

  // Nothing left to remove; the action is recorded in the audit log.
  assert.equal((await api('GET', '/admin/demo', undefined, owner)).body.present, false);
  const logs = (await api('GET', '/admin/audit?action=demo.removed', undefined, owner)).body.logs;
  assert.equal(logs.length, 1);
});
