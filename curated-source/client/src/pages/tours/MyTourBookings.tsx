import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Page } from '../../components/Layout';
import { Empty, ErrorNote, Notice, Spinner, StatusPill } from '../../components/ui';
import { api } from '../../lib/api';
import { countryName, date, dateRange, money } from '../../lib/format';
import { useApi, useDocumentTitle } from '../../lib/hooks';
import type { TourBooking } from '../../lib/types';

type Row = TourBooking & {
  tour: { title: string; slug: string; city: string; country: string; startDate: string; endDate: string; status: string };
  organiser: { name: string; phone?: string; email?: string; website?: string | null };
};

const STATUS_TEXT: Record<string, string> = {
  pending_payment: 'Waiting for your booking payment.',
  requested: 'Booking paid. The organiser will confirm your place, usually within 3 working days.',
  confirmed: 'Your place is confirmed. Pay the rest to the organiser at the destination.',
  declined: 'The organiser could not accept this booking. Your booking payment has been refunded.',
  cancelled: 'Cancelled. Any booking payment has been refunded.',
  expired: 'The payment was not completed, so no place was booked.',
};

export default function MyTourBookings() {
  useDocumentTitle('My tour bookings');
  const [params] = useSearchParams();
  const paidId = params.get('paid');
  const { data, reload } = useApi<{ bookings: Row[] }>('/tours/bookings');
  const [checking, setChecking] = useState(!!paidId);
  const [error, setError] = useState<unknown>(null);

  // Back from Stripe: confirm the payment directly in case Stripe's notification hasn't arrived yet.
  useEffect(() => {
    if (!paidId) return;
    let tries = 0;
    let timer: ReturnType<typeof setTimeout>;
    const check = async () => {
      try {
        const r = await api<{ status: string }>(`/tours/bookings/${paidId}/sync`, { body: {} });
        if (r.status !== 'pending_payment' || ++tries >= 5) {
          setChecking(false);
          return reload();
        }
      } catch {
        return setChecking(false);
      }
      timer = setTimeout(check, 2000);
    };
    check();
    return () => clearTimeout(timer);
  }, [paidId, reload]);

  if (!data) return <Spinner />;
  const cancel = async (b: Row) => {
    if (!window.confirm('Cancel this booking? Your booking payment will be refunded.')) return;
    setError(null);
    try {
      await api(`/tours/bookings/${b.id}/cancel`, { body: {} });
      reload();
    } catch (e) {
      setError(e);
    }
  };

  return (
    <Page className="py-12">
      <div className="eyebrow mb-3">Painting tours</div>
      <h1 className="mb-10 text-5xl">My tour bookings</h1>
      {(params.get('booked') || (paidId && !checking)) && <div className="mb-6"><Notice tone="ok">Thank you: your booking request has been sent to the organiser.</Notice></div>}
      {checking && <div className="mb-6"><Notice>Confirming your payment with Stripe…</Notice></div>}
      <ErrorNote error={error} />
      {!data.bookings.length ? (
        <Empty title="No tour bookings yet"><Link to="/tours" className="text-gold">Explore painting tours</Link></Empty>
      ) : (
        <div className="space-y-4">
          {data.bookings.map((b) => (
            <div key={b.id} className="card grid gap-4 p-6 md:grid-cols-[1fr_auto]">
              <div>
                <div className="mb-2 flex flex-wrap items-center gap-3 text-xs text-faint">
                  <StatusPill status={b.status} /> {b.reference} · booked {date(b.createdAt)}
                </div>
                <Link to={`/tours/${b.tour.slug}`} className="font-serif text-2xl hover:text-gold">{b.tour.title}</Link>
                <p className="mt-1 text-sm text-mute">{b.tour.city}, {countryName(b.tour.country)} · {dateRange(b.tour.startDate, b.tour.endDate)} · {b.seats} {b.seats === 1 ? 'place' : 'places'}</p>
                <p className="mt-3 text-sm text-mute">{STATUS_TEXT[b.status]}</p>
                {b.organiser.phone && (
                  <p className="mt-3 text-sm">
                    Organiser: <span className="text-bone">{b.organiser.name}</span> · {b.organiser.phone}
                    {b.organiser.email && <> · <a href={`mailto:${b.organiser.email}`} className="text-gold">{b.organiser.email}</a></>}
                  </p>
                )}
              </div>
              <div className="space-y-1 text-right text-sm">
                <div className="text-mute">Booking paid: <span className="tabular-nums text-bone">{money(b.feeCents, b.currency)}</span></div>
                <div className="text-mute">At destination: <span className="tabular-nums text-bone">{money(b.tourPriceCents, b.currency)}</span></div>
                {['pending_payment', 'requested'].includes(b.status) && (
                  <button onClick={() => cancel(b)} className="mt-3 text-[10px] uppercase tracking-[0.2em] text-faint hover:text-bad">Cancel booking</button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}
