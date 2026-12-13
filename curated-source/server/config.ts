import 'dotenv/config';
import path from 'node:path';

const env = process.env;
const isProd = env.NODE_ENV === 'production';

if (isProd && (!env.JWT_SECRET || env.JWT_SECRET.length < 32)) {
  throw new Error('JWT_SECRET must be set to a value of at least 32 characters in production');
}

export const config = {
  isProd,
  port: Number(env.PORT ?? 4000),
  jwtSecret: env.JWT_SECRET ?? 'dev-only-secret-do-not-use-in-production',
  jwtExpiresIn: '7d',
  databasePath: path.resolve(env.DATABASE_PATH ?? './data/curated-source.db'),
  uploadDir: path.resolve(env.UPLOAD_DIR ?? './uploads'),
  distDir: path.resolve('./dist'),
  corsOrigins: (env.CORS_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  commissionRate: Number(env.PLATFORM_COMMISSION ?? 0.15),
  // Payment & transfer charge on the full amount the buyer pays (price + shipping), deducted from the payout.
  transferFeeRate: Number(env.PLATFORM_TRANSFER_FEE ?? 0.045),
  // Curated Art booking fee on painting tours: a share of the organiser's price, added to it in the total shown,
  // and the only amount paid online. The organiser's price is paid at the destination.
  tourBookingFeeRate: Number(env.TOUR_BOOKING_FEE ?? 0.15),
  // Highest price allowed per work, and per buyer with one gallery over 90 days (linked purchases).
  // US$10,000 stays below the €10,000 threshold at which UK Art Market Participant AML rules apply.
  maxPriceCents: Math.round(Number(env.MAX_PRICE_USD ?? 10_000) * 100),
  // Brute-force protection: after this many failed sign-ins, the account (and the sending IP) is blocked.
  maxFailedLogins: Number(env.MAX_FAILED_LOGINS ?? 50),
  maxFailedLoginsPerIp: Number(env.MAX_FAILED_LOGINS_PER_IP ?? env.MAX_FAILED_LOGINS ?? 50),
  loginLockHours: Number(env.LOGIN_LOCK_HOURS ?? 48),
  // Canonical public address, used to build OAuth redirect URLs (e.g. https://www.curated-art.shop).
  publicUrl: (env.PUBLIC_URL ?? '').replace(/\/$/, ''),
  oauth: {
    google: { clientId: env.GOOGLE_CLIENT_ID ?? '', clientSecret: env.GOOGLE_CLIENT_SECRET ?? '' },
    facebook: { appId: env.FACEBOOK_APP_ID ?? '', appSecret: env.FACEBOOK_APP_SECRET ?? '' },
  },
  // Stripe payments. Without a secret key the checkout runs in demo mode and no money moves.
  stripe: {
    secretKey: env.STRIPE_SECRET_KEY?.trim() ?? '',
    publishableKey: env.STRIPE_PUBLISHABLE_KEY?.trim() ?? '',
    webhookSecret: env.STRIPE_WEBHOOK_SECRET?.trim() ?? '',
    // Country of the platform's own Stripe account (FITMORF LTD, United Kingdom).
    platformCountry: (env.STRIPE_PLATFORM_COUNTRY ?? 'GB').toUpperCase(),
  },
  // Learner's Hub: the teacher's share of each course sale, paid after a holding period (refunds, disputes).
  courseTeacherShare: Number(env.COURSE_TEACHER_SHARE ?? 0.5),
  coursePayoutDays: Number(env.COURSE_PAYOUT_DAYS ?? 14),
  // Bunny Stream video hosting for course lessons. Without these, lessons cannot have videos yet.
  bunny: {
    libraryId: env.BUNNY_STREAM_LIBRARY_ID?.trim() ?? '',
    apiKey: env.BUNNY_STREAM_API_KEY?.trim() ?? '',
    tokenKey: env.BUNNY_STREAM_TOKEN_KEY?.trim() ?? '',
  },
  // Outgoing email (password resets) over SMTP: your mailbox provider or an email service.
  mail: {
    host: env.SMTP_HOST?.trim() ?? '',
    port: Number(env.SMTP_PORT ?? 465),
    user: env.SMTP_USER?.trim() ?? '',
    pass: env.SMTP_PASS ?? '',
    from: env.MAIL_FROM?.trim() || 'Curated Art <support@curated-art.shop>',
  },
  // One-click demo sign-in buttons on the login page. Off in production unless explicitly enabled.
  showDemoLogins: env.SHOW_DEMO_LOGINS ? env.SHOW_DEMO_LOGINS === 'true' : !isProd,
  // Load the demo catalogue on boot when the database is empty (used for one-click hosted deployments).
  autoSeedDemo: env.AUTO_SEED_DEMO === 'true',
  maxUploadBytes: 25 * 1024 * 1024,
};
