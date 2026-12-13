import type { OrderStatus } from './types';

/** Listing price for display, respecting price on request. */
export const listingPrice = (l: { priceCents: number; currency: string; priceOnRequest?: boolean; gallery?: { showcase?: boolean } | null }) =>
  l.gallery?.showcase ? 'Showcase' : l.priceOnRequest ? 'Price on request' : money(l.priceCents, l.currency);

export const money = (cents: number, currency = 'USD', opts: { decimals?: boolean } = {}) =>
  new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency,
    maximumFractionDigits: opts.decimals ? 2 : 0,
    minimumFractionDigits: opts.decimals ? 2 : 0,
  }).format(cents / 100);

export const date = (iso: string, withTime = false) =>
  new Date(iso).toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit' } : {}),
  });

export const dims = (w: number | null, h: number | null, d: number | null) => {
  if (!w && !h) return null;
  const cm = [w, h, d].filter(Boolean).join(' × ');
  const inch = [w, h, d].filter(Boolean).map((v) => (v! / 2.54).toFixed(1)).join(' × ');
  return { cm: `${cm} cm`, in: `${inch} in` };
};

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: 'gold' | 'ok' | 'warn' | 'bad' | 'mute' }> = {
  pending: { label: 'Pending Payment', tone: 'mute' },
  in_escrow: { label: 'In Escrow', tone: 'gold' },
  dispatched: { label: 'Dispatched', tone: 'gold' },
  delivered: { label: 'Delivered', tone: 'ok' },
  released: { label: 'Released', tone: 'ok' },
  disputed: { label: 'Disputed', tone: 'bad' },
  refunded: { label: 'Refunded', tone: 'warn' },
  cancelled: { label: 'Cancelled', tone: 'mute' },
};

export const ESCROW_STAGES: OrderStatus[] = ['pending', 'in_escrow', 'dispatched', 'delivered', 'released'];

export const COUNTRIES: [string, string][] = [
  ['US', 'United States'], ['GB', 'United Kingdom'], ['FR', 'France'], ['DE', 'Germany'], ['IT', 'Italy'], ['ES', 'Spain'],
  ['DK', 'Denmark'], ['SE', 'Sweden'], ['NL', 'Netherlands'], ['CH', 'Switzerland'], ['BE', 'Belgium'], ['AT', 'Austria'],
  ['CA', 'Canada'], ['AU', 'Australia'], ['JP', 'Japan'], ['SG', 'Singapore'], ['HK', 'Hong Kong'], ['AE', 'United Arab Emirates'],
  ['IN', 'India'], ['BR', 'Brazil'], ['MX', 'Mexico'], ['KR', 'South Korea'], ['CN', 'China'], ['ZA', 'South Africa'],
  ['NP', 'Nepal'], ['LK', 'Sri Lanka'], ['TR', 'Türkiye'], ['GR', 'Greece'], ['PT', 'Portugal'], ['IE', 'Ireland'],
  ['NO', 'Norway'], ['MA', 'Morocco'], ['ID', 'Indonesia'], ['TH', 'Thailand'], ['VN', 'Vietnam'], ['NZ', 'New Zealand'],
];
export const countryName = (code: string) => COUNTRIES.find(([c]) => c === code)?.[1] ?? code;

/** "14 – 21 Mar 2027" style date range for tours. */
export function dateRange(start: string, end: string) {
  const s = new Date(`${start}T00:00:00Z`);
  const e = new Date(`${end}T00:00:00Z`);
  const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString('en-GB', { timeZone: 'UTC', ...o });
  if (start === end) return fmt(s, { day: 'numeric', month: 'short', year: 'numeric' });
  const sameYear = s.getUTCFullYear() === e.getUTCFullYear();
  const sameMonth = sameYear && s.getUTCMonth() === e.getUTCMonth();
  return `${fmt(s, sameMonth ? { day: 'numeric' } : sameYear ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric' })} – ${fmt(e, { day: 'numeric', month: 'short', year: 'numeric' })}`;
}

export const nights = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);

/** "1 h 05 min" / "12 min" / "45 s" */
export function duration(seconds: number) {
  if (!seconds) return '';
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  if (h) return `${h} h ${String(m).padStart(2, '0')} min`;
  return m ? `${m} min` : `${seconds} s`;
}
