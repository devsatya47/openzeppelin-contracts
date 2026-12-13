import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { CalendarDays, Check, MapPin, Users, X } from 'lucide-react';
import { Page } from '../../components/Layout';
import { MediaGallery } from '../../components/MediaGallery';
import { ShareButton } from '../../components/ShareButton';
import { AgreeCheckbox } from '../../components/AgreeCheckbox';
import { ErrorNote, Field, Notice, Spinner } from '../../components/ui';
import NotFound from '../NotFound';
import { api } from '../../lib/api';
import { useAuth } from '../../lib/auth';
import { countryName, dateRange, money, nights } from '../../lib/format';
import { useApi, useDocumentTitle, usePlatformConfig } from '../../lib/hooks';
import type { Tour, TourBooking } from '../../lib/types';

const lines = (s: string) => s.split('\n').map((l) => l.replace(/^[-•*]\s*/, '').trim()).filter(Boolean);

function BookingPanel({ tour }: { tour: Tour }) {
  const { user } = useAuth();
  const navigate = useNavigate();
  const { tourBookingFeeRate } = usePlatformConfig();
  const pct = Math.round(tourBookingFeeRate * 100);
  const [seats, setSeats] = useState(1);
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const max = Math.min(tour.seatsLeft, 20);

  return (
    <div className="card space-y-5 p-6">
      <div>
        <div className="text-[10px] uppercase tracking-[0.22em] text-faint">Full price per person</div>
        <div className="mt-1 font-serif text-4xl text-gold">{money(tour.totalCents, tour.currency)}</div>
      </div>
      <div className="border border-gold/40 bg-gold/[0.05] p-4 text-sm">
        <div className="font-serif text-xl text-gold">Book now for only {pct}%</div>
        <div className="mt-1 text-mute">Rest to be paid at the destination.</div>
      </div>
      <dl className="space-y-2 text-sm">
        <div className="flex justify-between"><dt className="text-mute">Pay now to book ({seats} {seats === 1 ? 'place' : 'places'})</dt><dd className="tabular-nums text-bone">{money(tour.feeCents * seats, tour.currency)}</dd></div>
        <div className="flex justify-between"><dt className="text-mute">Pay at the destination, to {tour.organiser?.name}</dt><dd className="tabular-nums text-bone">{money(tour.organiserPriceCents * seats, tour.currency)}</dd></div>
        <div className="flex justify-between border-t border-line pt-2"><dt>Total</dt><dd className="tabular-nums text-gold">{money(tour.totalCents * seats, tour.currency)}</dd></div>
      </dl>

      {tour.seatsLeft <= 0 ? (
        <Notice tone="warn">This tour is fully booked.</Notice>
      ) : !user ? (
        <Link to={`/login?next=/tours/${tour.slug}`} className="btn-gold w-full py-4">Sign in to book</Link>
      ) : (
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(null);
            try {
              const r = await api<{ booking: TourBooking; url: string | null }>(`/tours/${tour.id}/book`, { body: { seats, phone, message, acceptTerms: agreed } });
              if (r.url) return void window.location.assign(r.url);
              navigate(`/tours/bookings?booked=${r.booking.id}`);
            } catch (err) {
              setError(err);
              setBusy(false);
            }
          }}
        >
          <div className="grid grid-cols-[110px_1fr] gap-3">
            <Field label="Places">
              <select value={seats} onChange={(e) => setSeats(Number(e.target.value))} className="field">
                {Array.from({ length: max }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
              </select>
            </Field>
            <Field label="Phone">
              <input value={phone} onChange={(e) => setPhone(e.target.value)} className="field" type="tel" autoComplete="tel" required minLength={6} placeholder="For the organiser" />
            </Field>
          </div>
          <Field label="Message to the organiser (optional)">
            <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={2} className="field" maxLength={1000} placeholder="Experience level, dietary needs…" />
          </Field>
          <AgreeCheckbox checked={agreed} onChange={setAgreed}>
            I understand that my tour contract is with {tour.organiser?.name}, that I pay {money(tour.organiserPriceCents * seats, tour.currency)} to them at the destination,
            and I agree to the organiser’s terms below and Curated Art’s <Link to="/legal/terms" target="_blank">Terms of Service</Link>.
          </AgreeCheckbox>
          <ErrorNote error={error} />
          <button className="btn-gold w-full py-4" disabled={busy || !agreed}>
            {busy ? 'Opening secure payment…' : `Book now: pay ${money(tour.feeCents * seats, tour.currency)}`}
          </button>
          <p className="text-xs text-faint">Refunded in full if the organiser declines or cancels. {tour.seatsLeft} place{tour.seatsLeft === 1 ? '' : 's'} left.</p>
        </form>
      )}
    </div>
  );
}

export default function TourPage() {
  const { slug } = useParams();
  const { data, loading, error } = useApi<{ tour: Tour }>(`/tours/${slug}`);
  useDocumentTitle(data?.tour.title);
  if (loading && !data) return <Spinner />;
  if (error || !data) return <NotFound />;
  const t = data.tour;

  return (
    <>
      <div className="grid lg:grid-cols-[minmax(0,1fr)_460px]">
        {t.media.length ? <MediaGallery media={t.media} alt={t.title} /> : <div className="min-h-[40vh] bg-ink-3" />}
        <div className="border-line lg:border-l">
          <div className="space-y-6 p-6 sm:p-10 lg:sticky lg:top-20">
            {t.status !== 'approved' && <Notice tone="warn">Preview: this tour is {t.status} and not visible to the public.</Notice>}
            <div>
              <Link to="/tours" className="eyebrow hover:text-gold-bright">Painting tours</Link>
              <h1 className="mt-3 text-4xl leading-tight sm:text-5xl">{t.title}</h1>
              <div className="mt-4 space-y-1.5 text-sm text-mute">
                <div className="flex items-center gap-2"><MapPin size={14} /> {t.city}, {countryName(t.country)}</div>
                <div className="flex items-center gap-2"><CalendarDays size={14} /> {dateRange(t.startDate, t.endDate)} · {nights(t.startDate, t.endDate)} nights</div>
                <div className="flex items-center gap-2"><Users size={14} /> Small group of up to {t.seats}</div>
              </div>
            </div>
            <BookingPanel tour={t} />
            <div className="flex items-center justify-between text-xs text-faint">
              <span>Organised by <span className="text-mute">{t.organiser?.name}</span></span>
              <ShareButton path={`/tours/${t.slug}`} title={t.title} text={t.summary} image={t.media[0]?.url} />
            </div>
          </div>
        </div>
      </div>

      <Page className="py-20">
        <div className="grid gap-16 lg:grid-cols-[2fr_1fr]">
          <div className="space-y-14">
            {t.summary && <p className="font-serif text-2xl leading-relaxed text-bone/90">{t.summary}</p>}
            {t.itinerary && (
              <section>
                <div className="eyebrow mb-4">Itinerary</div>
                <div className="whitespace-pre-line leading-relaxed text-mute">{t.itinerary}</div>
              </section>
            )}
            <section className="grid gap-8 sm:grid-cols-2">
              <div>
                <div className="eyebrow mb-4">Included</div>
                <ul className="space-y-2 text-sm text-mute">{lines(t.included).map((l) => <li key={l} className="flex gap-2"><Check size={14} className="mt-0.5 shrink-0 text-gold" />{l}</li>)}</ul>
              </div>
              {t.excluded && (
                <div>
                  <div className="eyebrow mb-4">Not included</div>
                  <ul className="space-y-2 text-sm text-mute">{lines(t.excluded).map((l) => <li key={l} className="flex gap-2"><X size={14} className="mt-0.5 shrink-0 text-faint" />{l}</li>)}</ul>
                </div>
              )}
            </section>
            <section>
              <div className="eyebrow mb-4">Organiser’s terms: payment and cancellation</div>
              <div className="whitespace-pre-line text-sm leading-relaxed text-mute">{t.terms}</div>
            </section>
          </div>
          <aside className="space-y-6">
            <div className="border border-line p-6">
              <div className="eyebrow mb-3">Your organiser</div>
              <div className="font-serif text-2xl">{t.organiser?.name}</div>
              {t.organiser?.bio && <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-mute">{t.organiser.bio}</p>}
            </div>
            <p className="text-xs leading-relaxed text-faint">
              This tour is organised and run by {t.organiser?.name}, who is responsible for it under the{' '}
              <Link to="/legal/organiser-agreement" className="underline">Tour Organiser Agreement</Link>. Curated Art is the booking platform and does not provide
              travel, accommodation or workshops.
            </p>
          </aside>
        </div>
      </Page>
    </>
  );
}
