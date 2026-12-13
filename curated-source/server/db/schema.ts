import { sql } from 'drizzle-orm';
import { sqliteTable, text, integer, real, index, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

const timestamps = {
  createdAt: text('created_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
};

export const ROLES = ['buyer', 'seller', 'subadmin', 'superadmin'] as const;
export type Role = (typeof ROLES)[number];

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull(),
  role: text('role', { enum: ROLES }).notNull().default('buyer'),
  status: text('status', { enum: ['active', 'suspended'] }).notNull().default('active'),
  country: text('country').notNull().default('US'),
  // Brute-force protection: consecutive failed sign-ins, and the time the account is locked until.
  failedLoginCount: integer('failed_login_count').notNull().default(0),
  lockedUntil: text('locked_until'),
  // Sessions (JWTs) issued before this moment are rejected, so changing a password signs out other devices.
  passwordChangedAt: text('password_changed_at'),
  // Social sign-in: provider account ids. passwordSet is false for accounts created through Google/Facebook
  // until the user chooses a password in Account settings.
  googleSub: text('google_sub').unique(),
  facebookId: text('facebook_id').unique(),
  passwordSet: integer('password_set', { mode: 'boolean' }).notNull().default(true),
  ...timestamps,
});

export const GALLERY_STATUS = ['pending', 'approved', 'rejected', 'suspended'] as const;

export const galleries = sqliteTable(
  'galleries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    ownerId: integer('owner_id').notNull().references(() => users.id),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    tagline: text('tagline').notNull().default(''),
    bio: text('bio').notNull().default(''),
    location: text('location').notNull().default(''),
    country: text('country').notNull().default('US'),
    coverUrl: text('cover_url'),
    // When set, the gallery page banner shows this work's image instead of coverUrl.
    bannerListingId: integer('banner_listing_id'),
    status: text('status', { enum: GALLERY_STATUS }).notNull().default('pending'),
    featured: integer('featured', { mode: 'boolean' }).notNull().default(false),
    // Example gallery shown to illustrate the marketplace: works can be viewed, not bought or enquired about.
    showcase: integer('showcase', { mode: 'boolean' }).notNull().default(false),
    reviewNote: text('review_note'),
    // Stripe Connect (Express) account that receives the gallery's share of each sale.
    stripeAccountId: text('stripe_account_id'),
    stripePayoutsEnabled: integer('stripe_payouts_enabled', { mode: 'boolean' }).notNull().default(false),
    ...timestamps,
  },
  (t) => [uniqueIndex('galleries_owner_idx').on(t.ownerId)],
);

export const CATEGORY_STATUS = ['approved', 'pending', 'rejected'] as const;

export const categories = sqliteTable(
  'categories',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    parentId: integer('parent_id').references((): AnySQLiteColumn => categories.id),
    name: text('name').notNull(),
    slug: text('slug').notNull().unique(),
    description: text('description').notNull().default(''),
    status: text('status', { enum: CATEGORY_STATUS }).notNull().default('approved'),
    suggestedById: integer('suggested_by_id').references(() => users.id),
    sortOrder: integer('sort_order').notNull().default(0),
    ...timestamps,
  },
  (t) => [index('categories_parent_idx').on(t.parentId)],
);

// 'hidden' = published but taken off the public site by the gallery.
export const LISTING_STATUS = ['draft', 'active', 'hidden', 'reserved', 'sold', 'archived'] as const;

export const listings = sqliteTable(
  'listings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    galleryId: integer('gallery_id').notNull().references(() => galleries.id),
    categoryId: integer('category_id').notNull().references(() => categories.id),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    artist: text('artist').notNull(),
    year: integer('year'),
    medium: text('medium').notNull(),
    description: text('description').notNull().default(''),
    widthCm: real('width_cm'),
    heightCm: real('height_cm'),
    depthCm: real('depth_cm'),
    priceCents: integer('price_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    shippingDomesticCents: integer('shipping_domestic_cents').notNull().default(0),
    shippingInternationalCents: integer('shipping_international_cents').notNull().default(0),
    originCountry: text('origin_country').notNull().default('US'),
    provenance: text('provenance').notNull().default(''),
    edition: text('edition').notNull().default('Unique work'),
    certificateOfAuthenticity: integer('certificate_of_authenticity', { mode: 'boolean' }).notNull().default(true),
    status: text('status', { enum: LISTING_STATUS }).notNull().default('active'),
    featured: integer('featured', { mode: 'boolean' }).notNull().default(false),
    // Gallery-chosen position on its own page and in its inventory (lower = first).
    sortOrder: integer('sort_order').notNull().default(0),
    // Hide the price and take enquiries instead of online purchases.
    priceOnRequest: integer('price_on_request', { mode: 'boolean' }).notNull().default(false),
    views: integer('views').notNull().default(0),
    ...timestamps,
  },
  (t) => [
    index('listings_gallery_idx').on(t.galleryId),
    index('listings_category_idx').on(t.categoryId),
    index('listings_status_idx').on(t.status),
  ],
);

export const listingMedia = sqliteTable(
  'listing_media',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    listingId: integer('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
    kind: text('kind', { enum: ['image', 'video'] }).notNull().default('image'),
    url: text('url').notNull(),
    thumbUrl: text('thumb_url').notNull(),
    width: integer('width'),
    height: integer('height'),
    position: integer('position').notNull().default(0),
  },
  (t) => [index('listing_media_listing_idx').on(t.listingId)],
);

export const questions = sqliteTable(
  'questions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    listingId: integer('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
    askerId: integer('asker_id').notNull().references(() => users.id),
    body: text('body').notNull(),
    answer: text('answer'),
    answeredAt: text('answered_at'),
    ...timestamps,
  },
  (t) => [index('questions_listing_idx').on(t.listingId)],
);

export const ORDER_STATUS = [
  'pending',
  'in_escrow',
  'dispatched',
  'delivered',
  'released',
  'disputed',
  'refunded',
  'cancelled',
] as const;
export type OrderStatus = (typeof ORDER_STATUS)[number];

export const orders = sqliteTable(
  'orders',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reference: text('reference').notNull().unique(),
    buyerId: integer('buyer_id').notNull().references(() => users.id),
    listingId: integer('listing_id').notNull().references(() => listings.id),
    galleryId: integer('gallery_id').notNull().references(() => galleries.id),
    priceCents: integer('price_cents').notNull(),
    shippingCents: integer('shipping_cents').notNull(),
    totalCents: integer('total_cents').notNull(),
    commissionCents: integer('commission_cents').notNull(),
    // Payment & transfer charge (a share of everything the buyer paid), deducted from the gallery's payout.
    transferFeeCents: integer('transfer_fee_cents').notNull().default(0),
    currency: text('currency').notNull().default('USD'),
    shippingRegion: text('shipping_region', { enum: ['domestic', 'international'] }).notNull(),
    shippingAddress: text('shipping_address', { mode: 'json' }).$type<ShippingAddress>().notNull(),
    status: text('status', { enum: ORDER_STATUS }).notNull().default('pending'),
    carrier: text('carrier'),
    trackingNumber: text('tracking_number'),
    // Stripe references, set when payments run through Stripe (see server/lib/payments.ts).
    stripeSessionId: text('stripe_session_id'),
    // The reservation is kept until this time while a Stripe payment page is open.
    paymentExpiresAt: text('payment_expires_at'),
    stripePaymentIntentId: text('stripe_payment_intent_id'),
    stripeChargeId: text('stripe_charge_id'),
    stripeTransferId: text('stripe_transfer_id'),
    stripeRefundId: text('stripe_refund_id'),
    ...timestamps,
    updatedAt: text('updated_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [
    index('orders_buyer_idx').on(t.buyerId),
    index('orders_gallery_idx').on(t.galleryId),
    index('orders_status_idx').on(t.status),
  ],
);

export type ShippingAddress = {
  fullName: string;
  line1: string;
  line2?: string;
  city: string;
  region?: string;
  postalCode: string;
  country: string;
};

export const orderEvents = sqliteTable(
  'order_events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: integer('order_id').notNull().references(() => orders.id, { onDelete: 'cascade' }),
    status: text('status', { enum: ORDER_STATUS }).notNull(),
    note: text('note'),
    actorId: integer('actor_id').references(() => users.id),
    ...timestamps,
  },
  (t) => [index('order_events_order_idx').on(t.orderId)],
);

export const escrowTransactions = sqliteTable(
  'escrow_transactions',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: integer('order_id').notNull().references(() => orders.id),
    type: text('type', { enum: ['hold', 'release', 'refund', 'commission'] }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    reference: text('reference').notNull(),
    ...timestamps,
  },
  (t) => [index('escrow_order_idx').on(t.orderId)],
);

export const disputes = sqliteTable(
  'disputes',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    orderId: integer('order_id').notNull().references(() => orders.id),
    openedById: integer('opened_by_id').notNull().references(() => users.id),
    reason: text('reason').notNull(),
    previousStatus: text('previous_status', { enum: ORDER_STATUS }).notNull(),
    status: text('status', { enum: ['open', 'resolved_release', 'resolved_refund'] }).notNull().default('open'),
    resolution: text('resolution'),
    resolvedById: integer('resolved_by_id').references(() => users.id),
    resolvedAt: text('resolved_at'),
    ...timestamps,
  },
  (t) => [index('disputes_order_idx').on(t.orderId)],
);

export const reviews = sqliteTable('reviews', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  orderId: integer('order_id').notNull().unique().references(() => orders.id),
  listingId: integer('listing_id').notNull().references(() => listings.id),
  galleryId: integer('gallery_id').notNull().references(() => galleries.id),
  buyerId: integer('buyer_id').notNull().references(() => users.id),
  rating: integer('rating').notNull(),
  body: text('body').notNull().default(''),
  ...timestamps,
});

export const PAYOUT_STATUS = ['requested', 'approved', 'paid', 'rejected'] as const;

export const payouts = sqliteTable(
  'payouts',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    galleryId: integer('gallery_id').notNull().references(() => galleries.id),
    amountCents: integer('amount_cents').notNull(),
    method: text('method', { enum: ['bank_transfer', 'wire', 'paypal', 'stripe'] }).notNull(),
    destination: text('destination').notNull(),
    status: text('status', { enum: PAYOUT_STATUS }).notNull().default('requested'),
    note: text('note'),
    processedById: integer('processed_by_id').references(() => users.id),
    processedAt: text('processed_at'),
    ...timestamps,
  },
  (t) => [index('payouts_gallery_idx').on(t.galleryId)],
);

export const auditLogs = sqliteTable(
  'audit_logs',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    actorId: integer('actor_id').references(() => users.id),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: integer('entity_id'),
    metadata: text('metadata', { mode: 'json' }).$type<Record<string, unknown>>(),
    ip: text('ip'),
    ...timestamps,
  },
  (t) => [index('audit_entity_idx').on(t.entityType, t.entityId), index('audit_created_idx').on(t.createdAt)],
);

export const ENQUIRY_STATUS = ['new', 'replied', 'closed'] as const;

/** Private purchase enquiries (price-on-request or above-cap works), visible to the gallery only. */
export const enquiries = sqliteTable(
  'enquiries',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    listingId: integer('listing_id').notNull().references(() => listings.id, { onDelete: 'cascade' }),
    galleryId: integer('gallery_id').notNull().references(() => galleries.id),
    buyerId: integer('buyer_id').notNull().references(() => users.id),
    message: text('message').notNull(),
    status: text('status', { enum: ENQUIRY_STATUS }).notNull().default('new'),
    ...timestamps,
  },
  (t) => [index('enquiries_gallery_idx').on(t.galleryId)],
);

/** One-time "forgot password" links. Only a hash of the token is stored; the link expires after an hour. */
export const passwordResets = sqliteTable(
  'password_resets',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    userId: integer('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    tokenHash: text('token_hash').notNull().unique(),
    expiresAt: text('expires_at').notNull(),
    usedAt: text('used_at'),
    ...timestamps,
  },
  (t) => [index('password_resets_user_idx').on(t.userId)],
);

/* ---------- Painting tours ---------- */

/** A person or business that runs painting tours. Created when they accept the Tour Organiser Agreement. */
export const organisers = sqliteTable('organisers', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  userId: integer('user_id').notNull().unique().references(() => users.id),
  name: text('name').notNull(),
  bio: text('bio').notNull().default(''),
  phone: text('phone').notNull().default(''),
  country: text('country').notNull().default('IN'),
  website: text('website'),
  // Version of the Tour Organiser Agreement accepted, and when.
  acceptedPolicies: text('accepted_policies').notNull(),
  ...timestamps,
});

export const TOUR_STATUS = ['draft', 'pending', 'approved', 'rejected', 'cancelled'] as const;
export type TourMedia = { kind: 'image' | 'video'; url: string; thumbUrl: string; width: number | null; height: number | null };

export const tours = sqliteTable(
  'tours',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    organiserId: integer('organiser_id').notNull().references(() => organisers.id),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    city: text('city').notNull(),
    country: text('country').notNull(),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    endDate: text('end_date').notNull(),
    // The organiser's own price per participant, paid to them at the destination.
    priceCents: integer('price_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    seats: integer('seats').notNull(),
    summary: text('summary').notNull().default(''),
    itinerary: text('itinerary').notNull().default(''),
    included: text('included').notNull().default(''),
    excluded: text('excluded').notNull().default(''),
    terms: text('terms').notNull().default(''),
    media: text('media', { mode: 'json' }).$type<TourMedia[]>().notNull().default(sql`'[]'`),
    status: text('status', { enum: TOUR_STATUS }).notNull().default('draft'),
    reviewNote: text('review_note'),
    ...timestamps,
    updatedAt: text('updated_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [index('tours_status_idx').on(t.status, t.startDate), index('tours_organiser_idx').on(t.organiserId)],
);

export const TOUR_BOOKING_STATUS = ['pending_payment', 'requested', 'confirmed', 'declined', 'cancelled', 'expired'] as const;
export type TourBookingStatus = (typeof TOUR_BOOKING_STATUS)[number];

export const tourBookings = sqliteTable(
  'tour_bookings',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reference: text('reference').notNull().unique(),
    tourId: integer('tour_id').notNull().references(() => tours.id),
    participantId: integer('participant_id').notNull().references(() => users.id),
    seats: integer('seats').notNull(),
    // Organiser's price for all seats (paid at the destination) and Curated Art's booking fee (paid now).
    tourPriceCents: integer('tour_price_cents').notNull(),
    feeCents: integer('fee_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    phone: text('phone').notNull().default(''),
    message: text('message').notNull().default(''),
    status: text('status', { enum: TOUR_BOOKING_STATUS }).notNull().default('pending_payment'),
    stripeSessionId: text('stripe_session_id'),
    paymentExpiresAt: text('payment_expires_at'),
    stripePaymentIntentId: text('stripe_payment_intent_id'),
    stripeRefundId: text('stripe_refund_id'),
    paidAt: text('paid_at'),
    ...timestamps,
    updatedAt: text('updated_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [index('tour_bookings_tour_idx').on(t.tourId), index('tour_bookings_participant_idx').on(t.participantId)],
);

/* ---------- Art events (fairs, expos, biennales) ---------- */

export const EVENT_TYPES = ['fair', 'expo', 'biennale', 'exhibition', 'festival', 'auction', 'other'] as const;
export const EVENT_STATUS = ['pending', 'approved', 'rejected'] as const;

/** Listings of art events worldwide. Submitted by anyone signed in; public after an admin approves them. */
export const events = sqliteTable(
  'events',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    submittedById: integer('submitted_by_id').references(() => users.id, { onDelete: 'set null' }),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    type: text('type', { enum: EVENT_TYPES }).notNull().default('fair'),
    host: text('host').notNull().default(''),
    venue: text('venue').notNull().default(''),
    city: text('city').notNull(),
    country: text('country').notNull(),
    startDate: text('start_date').notNull(), // YYYY-MM-DD
    endDate: text('end_date').notNull(),
    website: text('website').notNull(),
    ticketInfo: text('ticket_info').notNull().default(''),
    description: text('description').notNull().default(''),
    imageUrl: text('image_url'),
    imageThumbUrl: text('image_thumb_url'),
    status: text('status', { enum: EVENT_STATUS }).notNull().default('pending'),
    reviewNote: text('review_note'),
    ...timestamps,
    updatedAt: text('updated_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [index('events_status_idx').on(t.status, t.endDate), index('events_submitter_idx').on(t.submittedById)],
);

/* ---------- Learner's Hub (courses) ---------- */

export const COURSE_LEVELS = ['beginner', 'intermediate', 'advanced', 'all'] as const;
export const COURSE_STATUS = ['draft', 'pending', 'approved', 'rejected', 'unpublished'] as const;

/** A video course taught by a seller (gallery or artist). */
export const courses = sqliteTable(
  'courses',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    galleryId: integer('gallery_id').notNull().references(() => galleries.id),
    title: text('title').notNull(),
    slug: text('slug').notNull().unique(),
    subtitle: text('subtitle').notNull().default(''),
    description: text('description').notNull().default(''),
    level: text('level', { enum: COURSE_LEVELS }).notNull().default('all'),
    priceCents: integer('price_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    coverUrl: text('cover_url'),
    coverThumbUrl: text('cover_thumb_url'),
    status: text('status', { enum: COURSE_STATUS }).notNull().default('draft'),
    reviewNote: text('review_note'),
    ...timestamps,
    updatedAt: text('updated_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
  },
  (t) => [index('courses_status_idx').on(t.status), index('courses_gallery_idx').on(t.galleryId)],
);

export const VIDEO_STATUS = ['none', 'uploading', 'processing', 'ready', 'failed'] as const;

export const lessons = sqliteTable(
  'lessons',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    courseId: integer('course_id').notNull().references(() => courses.id, { onDelete: 'cascade' }),
    position: integer('position').notNull().default(0),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    // Bunny Stream video id (GUID) and its processing state.
    videoId: text('video_id'),
    videoStatus: text('video_status', { enum: VIDEO_STATUS }).notNull().default('none'),
    durationSeconds: integer('duration_seconds').notNull().default(0),
    // A free preview lesson can be watched by anyone.
    preview: integer('preview', { mode: 'boolean' }).notNull().default(false),
    ...timestamps,
  },
  (t) => [index('lessons_course_idx').on(t.courseId, t.position)],
);

export const ENROLMENT_STATUS = ['pending_payment', 'active', 'refunded', 'expired'] as const;

/** A student's purchase of a course. The teacher's share is transferred after the holding period. */
export const enrolments = sqliteTable(
  'enrolments',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    reference: text('reference').notNull().unique(),
    courseId: integer('course_id').notNull().references(() => courses.id),
    studentId: integer('student_id').notNull().references(() => users.id),
    priceCents: integer('price_cents').notNull(),
    teacherShareCents: integer('teacher_share_cents').notNull(),
    currency: text('currency').notNull().default('USD'),
    status: text('status', { enum: ENROLMENT_STATUS }).notNull().default('pending_payment'),
    stripeSessionId: text('stripe_session_id'),
    paymentExpiresAt: text('payment_expires_at'),
    stripePaymentIntentId: text('stripe_payment_intent_id'),
    stripeChargeId: text('stripe_charge_id'),
    stripeTransferId: text('stripe_transfer_id'),
    stripeRefundId: text('stripe_refund_id'),
    paidAt: text('paid_at'),
    ...timestamps,
  },
  (t) => [index('enrolments_course_idx').on(t.courseId), index('enrolments_student_idx').on(t.studentId), uniqueIndex('enrolments_reference_idx').on(t.reference)],
);

/** Site-wide settings edited by admins (e.g. the painting-tours pop-up). One JSON value per key. */
export const siteSettings = sqliteTable('site_settings', {
  key: text('key').primaryKey(),
  value: text('value', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
  updatedAt: text('updated_at').notNull().default(sql`(strftime('%Y-%m-%dT%H:%M:%fZ','now'))`),
});
