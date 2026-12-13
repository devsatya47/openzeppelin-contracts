import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { X } from 'lucide-react';
import { api, mediaUrl } from '../lib/api';
import { usePlatformConfig } from '../lib/hooks';
import type { Tour } from '../lib/types';

const DELAY_MS = 30_000;
const SNOOZE_DAYS = 3;
const KEY = 'ca_tour_popup_closed';
// Pages where an invitation would interrupt (buying, signing in, dashboards) or repeat itself.
const QUIET = /^\/(tours|organiser|checkout|login|register|forgot-password|reset-password|auth|admin|vendor|orders|account)/;

function snoozed() {
  try {
    const at = Number(localStorage.getItem(KEY) ?? 0);
    return Date.now() - at < SNOOZE_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/** A gentle invitation to the painting tours, 30 seconds into a visit, at most once every few days. */
export function TourPopup() {
  const { pathname } = useLocation();
  const { tourBookingFeeRate } = usePlatformConfig();
  const [due, setDue] = useState(false);
  const [closed, setClosed] = useState(snoozed);
  const [tour, setTour] = useState<Tour | null>(null);

  useEffect(() => {
    if (closed) return;
    const timer = setTimeout(() => setDue(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, [closed]);

  useEffect(() => {
    if (!due || closed) return;
    api<{ tours: Tour[] }>('/tours').then((r) => setTour(r.tours.find((t) => t.media[0]) ?? null), () => {});
  }, [due, closed]);

  const close = () => {
    setClosed(true);
    try {
      localStorage.setItem(KEY, String(Date.now()));
    } catch {
      // Storage blocked: it simply shows again next visit.
    }
  };

  useEffect(() => {
    if (!due || closed) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [due, closed]);

  if (!due || closed || QUIET.test(pathname)) return null;
  const pct = Math.round(tourBookingFeeRate * 100);

  return (
    <aside
      role="dialog"
      aria-label="Painting tours"
      className="animate-fade-up fixed bottom-4 left-4 right-4 z-50 overflow-hidden border border-gold/40 bg-ink-2 shadow-2xl sm:left-auto sm:right-6 sm:bottom-6 sm:w-[380px]"
    >
      <button onClick={close} className="absolute right-3 top-3 z-10 bg-ink/70 p-1 text-mute hover:text-bone" aria-label="Close">
        <X size={16} />
      </button>
      {tour && <img src={mediaUrl(tour.media[0].thumbUrl)} alt="" className="h-36 w-full object-cover opacity-80" />}
      <div className="p-6">
        <div className="eyebrow mb-2">Painting tours</div>
        <h2 className="font-serif text-3xl leading-tight">Travel with experts. Paint the world.</h2>
        <ul className="mt-3 space-y-1 text-sm text-mute">
          <li>· Live workshops in nature, towns and markets</li>
          <li>· Meet other art lovers</li>
          <li>· Hotel, meals and logistics included</li>
        </ul>
        <p className="mt-4 text-sm text-bone">
          <span className="font-serif text-xl text-gold">Book now for only {pct}%</span>, rest to be paid at the destination.
        </p>
        <Link to="/tours" onClick={close} className="btn-gold mt-5 w-full">Explore painting tours</Link>
      </div>
    </aside>
  );
}
