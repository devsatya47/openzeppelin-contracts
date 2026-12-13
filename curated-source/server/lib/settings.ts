import { eq } from 'drizzle-orm';
import { db } from '../db/client';
import { siteSettings } from '../db/schema';

/** The floating invitation to the painting tours. */
export type TourPopupSettings = {
  enabled: boolean;
  headline: string;
  imageUrl: string | null;
  imageThumbUrl: string | null;
};

const DEFAULTS = {
  tourPopup: { enabled: true, headline: 'Paint the world with the masters', imageUrl: null, imageThumbUrl: null } as TourPopupSettings,
};
type Key = keyof typeof DEFAULTS;

export function getSetting<K extends Key>(key: K): (typeof DEFAULTS)[K] {
  const row = db.select().from(siteSettings).where(eq(siteSettings.key, key)).get();
  return { ...DEFAULTS[key], ...((row?.value as object) ?? {}) };
}

export function setSetting<K extends Key>(key: K, value: (typeof DEFAULTS)[K]) {
  const now = new Date().toISOString();
  db.insert(siteSettings)
    .values({ key, value: value as Record<string, unknown>, updatedAt: now })
    .onConflictDoUpdate({ target: siteSettings.key, set: { value: value as Record<string, unknown>, updatedAt: now } })
    .run();
  return getSetting(key);
}
