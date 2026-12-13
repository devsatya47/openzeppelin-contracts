import crypto from 'node:crypto';
import { Router } from 'express';
import { z } from 'zod';
import { and, eq, gt, isNull, ne } from 'drizzle-orm';
import { config } from '../config';
import { db } from '../db/client';
import { galleries, passwordResets, users, type Role } from '../db/schema';
import { currentUser, hashPassword, requireAuth, signToken, verifyPassword } from '../lib/auth';
import { permissionsFor } from '../lib/rbac';
import { badRequest, conflict, HttpError, unauthorized } from '../lib/errors';
import { audit } from '../lib/audit';
import { POLICIES_VERSION } from '../lib/legal';
import { sendMail } from '../lib/mail';

export const authRouter = Router();

const STAFF_ROLES: Role[] = ['subadmin', 'superadmin'];
const email = z.string().trim().toLowerCase().email();
/** Staff accounts guard the whole marketplace, so they need longer passwords. */
const passwordFor = (role: Role) =>
  STAFF_ROLES.includes(role)
    ? z.string().min(12, 'Admin passwords must be at least 12 characters').max(128)
    : z.string().min(8, 'Passwords must be at least 8 characters').max(128);

const registerSchema = z.object({
  name: z.string().trim().min(2).max(80),
  email,
  password: z.string().min(8).max(128),
  country: z.string().trim().length(2).toUpperCase().default('US'),
});

function profile(userId: number) {
  const user = db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
      country: users.country,
      createdAt: users.createdAt,
      passwordSet: users.passwordSet,
      googleSub: users.googleSub,
      facebookId: users.facebookId,
    })
    .from(users)
    .where(eq(users.id, userId))
    .get()!;
  const gallery =
    db
      .select({ id: galleries.id, name: galleries.name, slug: galleries.slug, status: galleries.status })
      .from(galleries)
      .where(eq(galleries.ownerId, userId))
      .get() ?? null;
  const { googleSub, facebookId, ...rest } = user;
  return { ...rest, gallery, permissions: permissionsFor(user.role), connected: { google: !!googleSub, facebook: !!facebookId } };
}

const lockedMessage = (until: string) =>
  `Too many failed sign-in attempts. This account is locked until ${new Date(until).toUTCString()}. Contact support if you need help.`;

authRouter.post('/register', async (req, res) => {
  const body = registerSchema.parse(req.body);
  const exists = db.select({ id: users.id }).from(users).where(eq(users.email, body.email)).get();
  if (exists) throw conflict('An account with this email already exists');
  const created = db
    .insert(users)
    .values({ name: body.name, email: body.email, country: body.country, passwordHash: await hashPassword(body.password) })
    .returning({ id: users.id })
    .get();
  req.user = { id: created.id, email: body.email, name: body.name, role: 'buyer' };
  audit(req, 'user.register', 'user', created.id, { acceptedPolicies: POLICIES_VERSION });
  res.status(201).json({ token: signToken(created), user: profile(created.id) });
});

authRouter.post('/login', async (req, res) => {
  const body = z.object({ email, password: z.string() }).parse(req.body);
  const user = db.select().from(users).where(eq(users.email, body.email)).get();

  // A locked account rejects every attempt, even with the right password, until the lock expires.
  if (user?.lockedUntil && Date.parse(user.lockedUntil) > Date.now()) throw new HttpError(423, lockedMessage(user.lockedUntil));

  if (!user || !(await verifyPassword(body.password, user.passwordHash))) {
    if (user) {
      const failures = user.failedLoginCount + 1;
      if (failures >= config.maxFailedLogins) {
        const until = new Date(Date.now() + config.loginLockHours * 3_600_000).toISOString();
        db.update(users).set({ failedLoginCount: 0, lockedUntil: until }).where(eq(users.id, user.id)).run();
        audit(req, 'user.locked', 'user', user.id, { failures, until });
        throw new HttpError(423, lockedMessage(until));
      }
      db.update(users).set({ failedLoginCount: failures, lockedUntil: null }).where(eq(users.id, user.id)).run();
    }
    throw unauthorized('Invalid email or password');
  }
  if (user.status !== 'active') throw unauthorized('This account has been suspended');
  if (user.failedLoginCount || user.lockedUntil) {
    db.update(users).set({ failedLoginCount: 0, lockedUntil: null }).where(eq(users.id, user.id)).run();
  }
  res.json({ token: signToken(user), user: profile(user.id) });
});

authRouter.get('/me', requireAuth, (req, res) => {
  res.json({ user: profile(currentUser(req).id) });
});

authRouter.patch('/me', requireAuth, (req, res) => {
  const body = z
    .object({ name: z.string().trim().min(2).max(80).optional(), country: z.string().trim().length(2).toUpperCase().optional() })
    .parse(req.body);
  db.update(users).set(body).where(eq(users.id, currentUser(req).id)).run();
  res.json({ user: profile(currentUser(req).id) });
});

/** Re-checks the signed-in user's current password before a sensitive change. */
async function confirmPassword(userId: number, password: string) {
  const row = db.select({ passwordHash: users.passwordHash }).from(users).where(eq(users.id, userId)).get();
  if (!row || !(await verifyPassword(password, row.passwordHash))) throw badRequest('Your current password is incorrect');
}

authRouter.post('/change-email', requireAuth, async (req, res) => {
  const body = z.object({ currentPassword: z.string(), newEmail: email }).parse(req.body);
  const user = currentUser(req);
  await confirmPassword(user.id, body.currentPassword);
  const taken = db.select({ id: users.id }).from(users).where(and(eq(users.email, body.newEmail), ne(users.id, user.id))).get();
  if (taken) throw conflict('Another account already uses this email');
  db.update(users).set({ email: body.newEmail }).where(eq(users.id, user.id)).run();
  audit(req, 'user.email_changed', 'user', user.id, { from: user.email, to: body.newEmail });
  res.json({ user: profile(user.id) });
});

authRouter.post('/change-password', requireAuth, async (req, res) => {
  const user = currentUser(req);
  const body = z.object({ currentPassword: z.string().default(''), newPassword: passwordFor(user.role) }).parse(req.body);
  // Accounts created with Google/Facebook have no password yet; they set their first one without it.
  const hasPassword = db.select({ set: users.passwordSet }).from(users).where(eq(users.id, user.id)).get()?.set ?? true;
  if (hasPassword) {
    await confirmPassword(user.id, body.currentPassword);
    if (body.currentPassword === body.newPassword) throw badRequest('Choose a password you have not used here before');
  }
  const changedAt = new Date().toISOString();
  db.update(users)
    .set({ passwordHash: await hashPassword(body.newPassword), passwordSet: true, passwordChangedAt: changedAt, failedLoginCount: 0, lockedUntil: null })
    .where(eq(users.id, user.id))
    .run();
  audit(req, 'user.password_changed', 'user', user.id);
  // Every other session is now invalid; hand this one a fresh token so the user stays signed in here.
  res.json({ token: signToken(user), user: profile(user.id) });
});

// ---------- Forgot password ----------

export const RESET_TTL_MINUTES = 60;
const RESETS_PER_HOUR = 3;
const hashToken = (t: string) => crypto.createHash('sha256').update(t).digest('hex');
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

/**
 * Emails a one-time reset link. Always answers the same way, so it can't be used to find out
 * which email addresses have accounts.
 */
authRouter.post('/forgot-password', async (req, res) => {
  const body = z.object({ email }).parse(req.body);
  const done = () => void res.json({ ok: true, message: 'If an account exists for that email, we have sent a link to reset the password.' });
  const user = db.select().from(users).where(eq(users.email, body.email)).get();
  if (!user || user.status !== 'active') return done();

  const since = new Date(Date.now() - 3_600_000).toISOString();
  const recent = db.select({ id: passwordResets.id }).from(passwordResets).where(and(eq(passwordResets.userId, user.id), gt(passwordResets.createdAt, since))).all();
  if (recent.length >= RESETS_PER_HOUR) return done();

  const token = crypto.randomBytes(32).toString('base64url');
  db.insert(passwordResets)
    .values({ userId: user.id, tokenHash: hashToken(token), expiresAt: new Date(Date.now() + RESET_TTL_MINUTES * 60_000).toISOString() })
    .run();
  // The token travels in the URL fragment, which browsers never send to servers or put in logs.
  const link = `${config.publicUrl || `${req.protocol}://${req.get('host')}`}/reset-password#token=${token}`;
  const first = user.name.split(' ')[0];
  try {
    await sendMail({
      to: user.email,
      subject: 'Reset your Curated Art password',
      text: `Hello ${first},\n\nWe received a request to reset the password for your Curated Art account. Open this link to choose a new password:\n\n${link}\n\nThe link works once and expires in ${RESET_TTL_MINUTES} minutes. If you did not ask for this, you can ignore this email: your password stays the same.\n\nCurated Art`,
      html: `<p>Hello ${escapeHtml(first)},</p><p>We received a request to reset the password for your Curated Art account.</p><p><a href="${link}" style="display:inline-block;padding:12px 20px;background:#d4af37;color:#111;text-decoration:none">Choose a new password</a></p><p>The link works once and expires in ${RESET_TTL_MINUTES} minutes. If you did not ask for this, you can ignore this email: your password stays the same.</p><p>Curated Art</p>`,
    });
    audit(req, 'user.password_reset_requested', 'user', user.id);
  } catch (err) {
    console.error('Password reset email failed', err);
  }
  done();
});

/** Sets a new password from a reset link, signs out every other device and signs this one in. */
authRouter.post('/reset-password', async (req, res) => {
  const body = z.object({ token: z.string().min(20).max(200), password: z.string() }).parse(req.body);
  const now = new Date().toISOString();
  const reset = db
    .select()
    .from(passwordResets)
    .where(and(eq(passwordResets.tokenHash, hashToken(body.token)), isNull(passwordResets.usedAt), gt(passwordResets.expiresAt, now)))
    .get();
  if (!reset) throw badRequest('This reset link has expired or has already been used. Please ask for a new one.');
  const user = db.select().from(users).where(eq(users.id, reset.userId)).get();
  if (!user || user.status !== 'active') throw badRequest('This account cannot be reset. Please contact support.');
  const password = passwordFor(user.role).parse(body.password);

  const passwordHash = await hashPassword(password);
  db.transaction((tx) => {
    tx.update(users)
      .set({ passwordHash, passwordSet: true, passwordChangedAt: new Date().toISOString(), failedLoginCount: 0, lockedUntil: null })
      .where(eq(users.id, user.id))
      .run();
    // Every outstanding link for this account stops working.
    tx.update(passwordResets).set({ usedAt: now }).where(and(eq(passwordResets.userId, user.id), isNull(passwordResets.usedAt))).run();
  });
  audit(req, 'user.password_reset', 'user', user.id);
  res.json({ token: signToken(user), user: profile(user.id) });
});
