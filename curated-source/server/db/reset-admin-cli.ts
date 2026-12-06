// Recovery for a forgotten admin sign-in. Run from Render → your service → Shell:
//   npm run reset-admin                      lists the admin accounts (emails only)
//   npm run reset-admin -- you@example.com   sets a new temporary password for that admin and prints it once
// The temporary password signs out every other device. Change it under Account settings after signing in.
import crypto from 'node:crypto';
import { eq, inArray } from 'drizzle-orm';
import { db } from './client';
import { runMigrations } from './migrate';
import { users } from './schema';
import { hashPassword } from '../lib/auth';

runMigrations(db);
const staff = db
  .select({ id: users.id, email: users.email, name: users.name, role: users.role, status: users.status })
  .from(users)
  .where(inArray(users.role, ['superadmin', 'subadmin']))
  .all();

const email = process.argv[2]?.trim().toLowerCase();
if (!email) {
  console.log('Admin accounts:');
  for (const s of staff) console.log(`  ${s.role === 'superadmin' ? 'Super-Admin' : 'Sub-Admin  '}  ${s.email}  (${s.name}${s.status === 'suspended' ? ', suspended' : ''})`);
  if (!staff.length) console.log('  (none)');
  console.log('\nTo set a new temporary password: npm run reset-admin -- <email from the list>');
  process.exit(0);
}

const user = staff.find((s) => s.email === email);
if (!user) {
  console.error(`${email} is not an admin account. Run "npm run reset-admin" to list them.`);
  process.exit(1);
}
// 18 random characters plus a symbol and digit, so it meets the 12+ character admin rule.
const temporary = `${crypto.randomBytes(14).toString('base64url')}#7`;
db.update(users)
  .set({ passwordHash: await hashPassword(temporary), passwordSet: true, passwordChangedAt: new Date().toISOString(), status: 'active', failedLoginCount: 0, lockedUntil: null })
  .where(eq(users.id, user.id))
  .run();
console.log(`New temporary password for ${email}:\n\n    ${temporary}\n\nSign in at /login, then change it under Account settings. This password is shown only once.`);
