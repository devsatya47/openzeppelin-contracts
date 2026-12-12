/**
 * "Remove demo content" for going live: deletes the demo accounts created by `npm run seed`
 * (or AUTO_SEED_DEMO) together with their galleries, works, orders and uploads.
 *
 * Kept: every other account, all staff accounts, categories and the audit log.
 * Demo staff accounts still using their public demo password are suspended, not deleted.
 */
import { and, eq, inArray, ne, or } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import {
  auditLogs,
  categories,
  disputes,
  enquiries,
  escrowTransactions,
  galleries,
  listingMedia,
  listings,
  orderEvents,
  orders,
  payouts,
  questions,
  reviews,
  users,
} from '../db/schema';
import { DEMO_PASSWORDS } from '../db/demo';
import { verifyPassword } from './auth';
import { badRequest, conflict } from './errors';
import { removeUnusedUploads } from './listings';

/** The accounts the demo seed creates. */
export const DEMO_EMAILS = [
  'admin@curated-source.com',
  'moderator@curated-source.com',
  'lumiere@curated-source.com',
  'noir@curated-source.com',
  'formvoid@curated-source.com',
  'pending.seller@curated-source.com',
  'buyer@curated-source.com',
  'collector@curated-source.com',
];

const STAFF = ['subadmin', 'superadmin'];
const HOLDING = ['in_escrow', 'dispatched', 'delivered', 'disputed'] as const;
const liveMode = () => config.stripe.secretKey.startsWith('sk_live_') || config.stripe.secretKey.startsWith('rk_live_');

const usesDemoPassword = (hash: string) =>
  Promise.all(Object.values(DEMO_PASSWORDS).map((pw) => verifyPassword(pw, hash))).then((r) => r.some(Boolean));

/** Works out what removal would touch, without changing anything. */
export async function demoPlan(requesterId: number) {
  const demo = db.select().from(users).where(inArray(users.email, DEMO_EMAILS)).all();
  const remove = demo.filter((u) => !STAFF.includes(u.role) && u.id !== requesterId);
  const staff = demo.filter((u) => (STAFF.includes(u.role) || u.id === requesterId) && u.status !== 'suspended');
  const staffWithDemoPassword: { id: number; email: string; self: boolean }[] = [];
  for (const u of staff) {
    if (await usesDemoPassword(u.passwordHash)) staffWithDemoPassword.push({ id: u.id, email: u.email, self: u.id === requesterId });
  }

  const userIds = remove.map((u) => u.id);
  const gs = userIds.length ? db.select().from(galleries).where(inArray(galleries.ownerId, userIds)).all() : [];
  const galleryIds = gs.map((g) => g.id);
  const listingIds = galleryIds.length
    ? db.select({ id: listings.id }).from(listings).where(inArray(listings.galleryId, galleryIds)).all().map((l) => l.id)
    : [];
  const orderConds = [
    galleryIds.length ? inArray(orders.galleryId, galleryIds) : undefined,
    userIds.length ? inArray(orders.buyerId, userIds) : undefined,
    listingIds.length ? inArray(orders.listingId, listingIds) : undefined,
  ].filter(Boolean);
  const os = orderConds.length ? db.select().from(orders).where(or(...orderConds)).all() : [];
  // Real (live-mode) money still held for an order must be settled before its records go.
  const holdingLiveMoney = liveMode()
    ? os.filter((o) => (HOLDING as readonly string[]).includes(o.status) && o.stripePaymentIntentId).map((o) => o.reference)
    : [];

  const showcaseActive = gs.length > 0 && gs.every((g) => g.showcase) && remove.every((u) => u.status === 'suspended');
  return {
    present: remove.length > 0 || staffWithDemoPassword.length > 0,
    showcaseActive,
    users: remove.map((u) => ({ id: u.id, email: u.email, name: u.name, role: u.role })),
    galleries: gs.map((g) => ({ id: g.id, name: g.name })),
    listingCount: listingIds.length,
    orderCount: os.length,
    staffWithDemoPassword,
    holdingLiveMoney,
    ids: { userIds, galleryIds, listingIds, orderIds: os.map((o) => o.id) },
  };
}

/** Deletes the demo content in one transaction, then removes its uploaded images. */
export async function removeDemoContent(requesterId: number) {
  const plan = await demoPlan(requesterId);
  if (plan.staffWithDemoPassword.some((s) => s.self)) {
    throw badRequest('Your own account still uses a public demo password. Change it under Account settings first, then try again.');
  }
  if (plan.holdingLiveMoney.length) {
    throw conflict(`These orders still hold a buyer's payment: ${plan.holdingLiveMoney.join(', ')}. Release or refund them first.`);
  }
  const { userIds, galleryIds, listingIds, orderIds } = plan.ids;
  const files: string[] = [];

  db.transaction((tx) => {
    const any = <T>(ids: number[], fn: () => T) => (ids.length ? fn() : undefined);
    const anyOf = (...c: (ReturnType<typeof inArray> | undefined)[]) => or(...c.filter(Boolean));

    // Orders and everything recorded against them.
    any(orderIds, () => {
      tx.delete(reviews).where(inArray(reviews.orderId, orderIds)).run();
      tx.delete(disputes).where(inArray(disputes.orderId, orderIds)).run();
      tx.delete(escrowTransactions).where(inArray(escrowTransactions.orderId, orderIds)).run();
      tx.delete(orderEvents).where(inArray(orderEvents.orderId, orderIds)).run();
    });
    // Reviews, disputes, questions and enquiries by demo people on works that stay.
    if (userIds.length || galleryIds.length || listingIds.length) {
      const reviewCond = anyOf(
        userIds.length ? inArray(reviews.buyerId, userIds) : undefined,
        galleryIds.length ? inArray(reviews.galleryId, galleryIds) : undefined,
        listingIds.length ? inArray(reviews.listingId, listingIds) : undefined,
      );
      if (reviewCond) tx.delete(reviews).where(reviewCond).run();
      any(userIds, () => tx.delete(disputes).where(inArray(disputes.openedById, userIds)).run());
      const enquiryCond = anyOf(
        userIds.length ? inArray(enquiries.buyerId, userIds) : undefined,
        galleryIds.length ? inArray(enquiries.galleryId, galleryIds) : undefined,
        listingIds.length ? inArray(enquiries.listingId, listingIds) : undefined,
      );
      if (enquiryCond) tx.delete(enquiries).where(enquiryCond).run();
      const questionCond = anyOf(
        userIds.length ? inArray(questions.askerId, userIds) : undefined,
        listingIds.length ? inArray(questions.listingId, listingIds) : undefined,
      );
      if (questionCond) tx.delete(questions).where(questionCond).run();
    }
    any(orderIds, () => tx.delete(orders).where(inArray(orders.id, orderIds)).run());

    // Works, their images, payouts and the galleries themselves.
    any(listingIds, () => {
      for (const m of tx.select().from(listingMedia).where(inArray(listingMedia.listingId, listingIds)).all()) files.push(m.url, m.thumbUrl);
      tx.update(galleries).set({ bannerListingId: null }).where(inArray(galleries.bannerListingId, listingIds)).run();
      tx.delete(listingMedia).where(inArray(listingMedia.listingId, listingIds)).run();
      tx.delete(listings).where(inArray(listings.id, listingIds)).run();
    });
    any(galleryIds, () => {
      for (const g of tx.select({ cover: galleries.coverUrl }).from(galleries).where(inArray(galleries.id, galleryIds)).all()) if (g.cover) files.push(g.cover);
      tx.delete(payouts).where(inArray(payouts.galleryId, galleryIds)).run();
      tx.delete(galleries).where(inArray(galleries.id, galleryIds)).run();
    });

    // Keep the history that remains, without pointing at deleted people.
    any(userIds, () => {
      tx.update(categories).set({ suggestedById: null }).where(inArray(categories.suggestedById, userIds)).run();
      tx.update(orderEvents).set({ actorId: null }).where(inArray(orderEvents.actorId, userIds)).run();
      tx.update(disputes).set({ resolvedById: null }).where(inArray(disputes.resolvedById, userIds)).run();
      tx.update(payouts).set({ processedById: null }).where(inArray(payouts.processedById, userIds)).run();
      tx.update(auditLogs).set({ actorId: null }).where(inArray(auditLogs.actorId, userIds)).run();
      tx.delete(users).where(inArray(users.id, userIds)).run();
    });

    // Demo staff accounts whose password is public can no longer sign in.
    const suspend = plan.staffWithDemoPassword.filter((s) => !s.self).map((s) => s.id);
    if (suspend.length) tx.update(users).set({ status: 'suspended' }).where(inArray(users.id, suspend)).run();
  });

  removeUnusedUploads(files);
  return {
    removedUsers: userIds.length,
    removedGalleries: galleryIds.length,
    removedListings: listingIds.length,
    removedOrders: orderIds.length,
    suspendedStaff: plan.staffWithDemoPassword.filter((s) => !s.self).map((s) => s.email),
  };
}

/**
 * Keeps the demo galleries visible as a showcase instead of deleting them: prices are hidden,
 * nothing can be bought, enquired about or asked, invented reviews and Q&A are hidden, and every
 * demo account is locked (their passwords are public). "Remove demo content" still works later.
 */
export async function showcaseDemoContent(requesterId: number) {
  const plan = await demoPlan(requesterId);
  if (plan.staffWithDemoPassword.some((s) => s.self)) {
    throw badRequest('Your own account still uses a public demo password. Change it under Account settings first, then try again.');
  }
  const { userIds, galleryIds, listingIds } = plan.ids;
  const now = new Date().toISOString();
  let cancelled = 0;
  db.transaction((tx) => {
    if (galleryIds.length) {
      tx.update(galleries).set({ showcase: true }).where(inArray(galleries.id, galleryIds)).run();
      // A demo gallery still waiting for approval is taken out of the approval queue.
      tx.update(galleries).set({ status: 'suspended' }).where(and(inArray(galleries.id, galleryIds), ne(galleries.status, 'approved'))).run();
    }
    if (listingIds.length) {
      tx.update(listings).set({ priceOnRequest: true }).where(inArray(listings.id, listingIds)).run();
      // Unpaid reservations on showcase works are released.
      const pending = tx.select().from(orders).where(and(inArray(orders.listingId, listingIds), eq(orders.status, 'pending'))).all();
      for (const o of pending) {
        tx.update(orders).set({ status: 'cancelled', updatedAt: now }).where(eq(orders.id, o.id)).run();
        tx.update(listings).set({ status: 'active' }).where(and(eq(listings.id, o.listingId), eq(listings.status, 'reserved'))).run();
        tx.insert(orderEvents).values({ orderId: o.id, status: 'cancelled', note: 'Cancelled: the work became a showcase piece' }).run();
        cancelled++;
      }
    }
    const lock = [...userIds, ...plan.staffWithDemoPassword.filter((s) => !s.self).map((s) => s.id)];
    if (lock.length) tx.update(users).set({ status: 'suspended' }).where(inArray(users.id, lock)).run();
  });
  return {
    showcaseGalleries: galleryIds.length,
    showcaseListings: listingIds.length,
    lockedAccounts: userIds.length + plan.staffWithDemoPassword.filter((s) => !s.self).length,
    cancelledReservations: cancelled,
  };
}
