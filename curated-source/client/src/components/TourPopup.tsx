import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { ArrowRight, X } from 'lucide-react';
import { mediaUrl } from '../lib/api';
import { usePlatformConfig } from '../lib/hooks';
import { PaintingInNatureArt } from './PaintingInNatureArt';

const DELAY_MS = 30_000;
const SNOOZE_DAYS = 3;
const KEY = 'ca_tour_popup_closed';
// Pages where an invitation would interrupt (buying, signing in, dashboards) or repeat itself.
const QUIET = /^\/(tours|organiser|checkout|login|register|forgot-password|reset-password|auth|admin|vendor|orders|account)/;

function snoozed() {
  try {
    return Date.now() - Number(localStorage.getItem(KEY) ?? 0) < SNOOZE_DAYS * 86_400_000;
  } catch {
    return false;
  }
}

/**
 * Invitation to the painting tours: slides in from the left 30 seconds into a visit, at most once
 * every few days. Its image and headline are set in Admin → Tours.
 */
export function TourPopup() {
  const { pathname } = useLocation();
  const { tourBookingFeeRate, tourPopup } = usePlatformConfig();
  const [due, setDue] = useState(false);
  const [closed, setClosed] = useState(snoozed);

  useEffect(() => {
    if (closed) return;
    const timer = setTimeout(() => setDue(true), DELAY_MS);
    return () => clearTimeout(timer);
  }, [closed]);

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

  if (!due || closed || QUIET.test(pathname) || tourPopup?.enabled === false) return null;
  const pct = Math.round(tourBookingFeeRate * 100);
  const headline = tourPopup?.headline || 'Paint the world with the masters';

  return (
    <aside
      role="dialog"
      aria-label="Painting tours"
      className="animate-slide-in-left fixed bottom-4 left-4 right-4 z-50 sm:bottom-auto sm:right-auto sm:top-1/2 sm:w-[420px] sm:-translate-y-1/2"
    >
      {/* Gallery-style frame: a thick gold border with a fine inner gold line. */}
      <div className="animate-gold-glow relative max-h-[calc(100vh-2rem)] overflow-y-auto border-[3px] border-gold bg-ink p-1.5">
        <div className="relative overflow-hidden border border-gold/50 bg-ink-2">
          <button onClick={close} className="absolute right-3 top-3 z-10 flex h-8 w-8 items-center justify-center border border-gold/60 bg-ink/80 text-gold hover:bg-gold hover:text-ink" aria-label="Close">
            <X size={15} />
          </button>
          <div className="relative aspect-[16/8] overflow-hidden sm:aspect-[16/10]">
            {tourPopup?.imageUrl ? (
              <img src={mediaUrl(tourPopup.imageUrl)} alt="Painting in nature on a Curated Art tour" className="animate-ken-burns h-full w-full object-cover" />
            ) : (
              <PaintingInNatureArt className="h-full w-full" />
            )}
            <div className="absolute inset-x-0 bottom-0 h-1/4 bg-gradient-to-t from-ink-2 to-transparent" />
            <div className="absolute left-3 top-3 border border-gold bg-ink/85 px-3 py-1.5 text-[10px] uppercase tracking-[0.25em] text-gold backdrop-blur">
              Painting tours
            </div>
          </div>
          <div className="px-5 pb-4 pt-3 sm:px-6 sm:pb-6 sm:pt-4">
            <h2 className="font-serif text-[1.5rem] leading-[1.1] text-bone sm:text-[1.9rem]">{headline}</h2>
            <ul className="mt-4 hidden grid-cols-2 sm:grid gap-x-4 gap-y-1.5 text-[13px] text-mute">
              <li className="flex gap-2"><span className="text-gold">◆</span> Travel with experts</li>
              <li className="flex gap-2"><span className="text-gold">◆</span> Live workshops</li>
              <li className="flex gap-2"><span className="text-gold">◆</span> Paint in nature</li>
              <li className="flex gap-2"><span className="text-gold">◆</span> Meet art lovers</li>
              <li className="col-span-2 flex gap-2"><span className="text-gold">◆</span> Hotel, meals &amp; logistics included</li>
            </ul>
            <div className="mt-3 border-y border-gold/30 py-2 text-center sm:mt-5 sm:py-3">
              <div className="font-serif text-2xl text-gold">Book now for only {pct}%</div>
              <div className="text-xs uppercase tracking-[0.2em] text-faint">rest to be paid at the destination</div>
            </div>
            <Link to="/tours" onClick={close} className="btn-gold mt-4 w-full py-3 sm:mt-5 sm:py-4">
              Explore painting tours <ArrowRight size={14} />
            </Link>
            <button onClick={close} className="mt-2 w-full text-center sm:mt-3 text-[10px] uppercase tracking-[0.25em] text-faint hover:text-mute">Maybe later</button>
          </div>
        </div>
      </div>
    </aside>
  );
}
