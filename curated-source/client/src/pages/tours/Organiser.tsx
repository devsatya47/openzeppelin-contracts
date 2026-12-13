import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { Page } from '../../components/Layout';
import { AgreeCheckbox } from '../../components/AgreeCheckbox';
import { Empty, ErrorNote, Field, Notice, Spinner, StatusPill, Tabs } from '../../components/ui';
import { api } from '../../lib/api';
import { COUNTRIES, countryName, date, dateRange, money } from '../../lib/format';
import { useApi, useDocumentTitle, usePlatformConfig } from '../../lib/hooks';
import type { Tour, TourBooking } from '../../lib/types';

type OrganiserProfile = { id: number; name: string; bio: string; phone: string; country: string; website: string | null };
type Booking = TourBooking & { participant: { name: string; email: string; country: string }; tourTitle: string };
type Data = { organiser: OrganiserProfile | null; tours: Tour[]; bookings: Booking[] };

function ProfileForm({ initial, join, onSaved }: { initial?: OrganiserProfile; join?: boolean; onSaved: () => void }) {
  const [f, setF] = useState({ name: initial?.name ?? '', bio: initial?.bio ?? '', phone: initial?.phone ?? '', country: initial?.country ?? 'IN', website: initial?.website ?? '' });
  const [agreed, setAgreed] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [saved, setSaved] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form
      className="grid max-w-3xl gap-5 sm:grid-cols-2"
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        try {
          await api('/tours/organiser', { method: join ? 'POST' : 'PATCH', body: { ...f, ...(join ? { acceptAgreement: agreed } : {}) } });
          setSaved(true);
          onSaved();
        } catch (err) {
          setError(err);
        }
      }}
    >
      <Field label="Organiser or business name"><input value={f.name} onChange={set('name')} className="field" required minLength={2} /></Field>
      <Field label="Phone (shared with booked participants)"><input value={f.phone} onChange={set('phone')} className="field" type="tel" required minLength={6} /></Field>
      <Field label="Based in">
        <select value={f.country} onChange={set('country')} className="field">{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select>
      </Field>
      <Field label="Website (optional)"><input value={f.website} onChange={set('website')} className="field" type="url" placeholder="https://" /></Field>
      <div className="sm:col-span-2"><Field label="About you and your tours"><textarea value={f.bio} onChange={set('bio')} rows={4} className="field" /></Field></div>
      {join && (
        <div className="sm:col-span-2">
          <AgreeCheckbox checked={agreed} onChange={setAgreed}>
            I have read and agree to the <Link to="/legal/organiser-agreement" target="_blank">Tour Organiser Agreement</Link>. I confirm that I hold all licences,
            registrations, permissions and insurance required by the law of each country where my tours are offered and run, and that I will provide copies on request.
          </AgreeCheckbox>
        </div>
      )}
      <div className="space-y-3 sm:col-span-2">
        <ErrorNote error={error} />
        {saved && !join && <Notice tone="ok">Profile saved.</Notice>}
        <button className="btn-gold" disabled={join && !agreed}>{join ? 'Become a tour organiser' : 'Save profile'}</button>
      </div>
    </form>
  );
}

function ToursTab({ tours, reload }: { tours: Tour[]; reload: () => void }) {
  const [error, setError] = useState<unknown>(null);
  const cancel = async (t: Tour) => {
    if (!window.confirm(`Cancel “${t.title}”? Every participant who has booked is refunded their booking payment, and the tour is removed from the site.`)) return;
    setError(null);
    try {
      await api(`/tours/manage/${t.id}/cancel`, { body: {} });
      reload();
    } catch (e) {
      setError(e);
    }
  };
  return (
    <div className="space-y-4">
      <div className="flex justify-end"><Link to="/organiser/tours/new" className="btn-gold btn-sm"><Plus size={12} /> New tour</Link></div>
      <ErrorNote error={error} />
      {!tours.length ? (
        <Empty title="No tours yet">Create your first tour. It goes live after our team has reviewed it.</Empty>
      ) : (
        tours.map((t) => (
          <div key={t.id} className="card flex flex-wrap items-center gap-4 p-5">
            <div className="min-w-0 flex-1">
              <div className="mb-1 flex items-center gap-3"><StatusPill status={t.status} /><span className="text-xs text-faint">{dateRange(t.startDate, t.endDate)}</span></div>
              <div className="font-serif text-2xl">{t.title}</div>
              <div className="text-sm text-mute">
                {t.city}, {countryName(t.country)} · your price {money(t.priceCents, t.currency)} · shown at {money(t.totalCents, t.currency)} · {t.seats - t.seatsLeft}/{t.seats} booked
              </div>
              {t.reviewNote && <p className="mt-1 text-xs text-bad">Review note: {t.reviewNote}</p>}
            </div>
            <div className="space-x-4 text-[10px] uppercase tracking-[0.18em]">
              {t.status !== 'cancelled' && <Link to={`/organiser/tours/${t.id}`} className="text-mute hover:text-gold">Edit</Link>}
              <Link to={`/tours/${t.slug}`} className="text-mute hover:text-gold">{t.status === 'approved' ? 'View' : 'Preview'}</Link>
              {['approved', 'pending', 'draft'].includes(t.status) && <button onClick={() => cancel(t)} className="uppercase text-mute hover:text-bad">Cancel tour</button>}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

function BookingsTab({ bookings, reload }: { bookings: Booking[]; reload: () => void }) {
  const [error, setError] = useState<unknown>(null);
  const act = async (b: Booking, action: 'confirm' | 'decline') => {
    if (action === 'decline' && !window.confirm('Decline this booking? The participant is refunded their booking payment.')) return;
    setError(null);
    try {
      await api(`/tours/manage/bookings/${b.id}/${action}`, { body: {} });
      reload();
    } catch (e) {
      setError(e);
    }
  };
  if (!bookings.length) return <Empty title="No bookings yet">Paid booking requests appear here for you to confirm.</Empty>;
  return (
    <div className="space-y-4">
      <ErrorNote error={error} />
      {bookings.map((b) => (
        <div key={b.id} className={`card grid gap-4 p-5 md:grid-cols-[1fr_auto] ${b.status === 'requested' ? 'border-gold/40' : ''}`}>
          <div>
            <div className="mb-1 flex flex-wrap items-center gap-3 text-xs text-faint"><StatusPill status={b.status} /> {b.reference} · {date(b.createdAt)}</div>
            <div className="font-serif text-xl">{b.tourTitle}</div>
            <p className="mt-1 text-sm text-mute">
              {b.participant.name} ({countryName(b.participant.country)}) · {b.seats} {b.seats === 1 ? 'place' : 'places'} ·{' '}
              <a href={`mailto:${b.participant.email}`} className="text-gold">{b.participant.email}</a> · {b.phone}
            </p>
            {b.message && <p className="mt-2 border-l border-gold/40 pl-3 text-sm text-mute">{b.message}</p>}
          </div>
          <div className="space-y-2 text-right text-sm">
            <div className="text-mute">You collect at destination: <span className="tabular-nums text-bone">{money(b.tourPriceCents, b.currency)}</span></div>
            {b.status === 'requested' && (
              <div className="flex justify-end gap-3">
                <button onClick={() => act(b, 'decline')} className="btn-ghost btn-sm">Decline</button>
                <button onClick={() => act(b, 'confirm')} className="btn-gold btn-sm">Confirm place</button>
              </div>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

export default function Organiser() {
  useDocumentTitle('Tour organiser');
  const { data, reload } = useApi<Data>('/tours/organiser');
  const [params, setParams] = useSearchParams();
  const { tourBookingFeeRate } = usePlatformConfig();
  const tab = (params.get('tab') as 'tours' | 'bookings' | 'profile') ?? 'tours';
  if (!data) return <Spinner />;

  if (!data.organiser) {
    return (
      <Page className="py-12">
        <div className="eyebrow mb-3">Painting tours</div>
        <h1 className="mb-4 text-5xl">List your painting tours</h1>
        <p className="mb-10 max-w-2xl text-mute">
          Reach art lovers worldwide. Participants see your price plus our {Math.round(tourBookingFeeRate * 100)}% booking fee, book by paying only the fee online, and
          pay your price to you at the destination. You stay the organiser and keep your full price.
        </p>
        <ProfileForm join onSaved={reload} />
      </Page>
    );
  }

  const pending = data.bookings.filter((b) => b.status === 'requested').length;
  return (
    <Page className="py-12">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="eyebrow mb-3">Tour organiser</div>
          <h1 className="text-5xl">{data.organiser.name}</h1>
        </div>
        <Link to="/organiser/tours/new" className="btn-gold"><Plus size={14} /> New tour</Link>
      </div>
      <Tabs
        value={tab}
        onChange={(t) => setParams({ tab: t })}
        tabs={[
          { id: 'tours', label: 'My tours' },
          { id: 'bookings', label: 'Bookings', badge: pending },
          { id: 'profile', label: 'Profile' },
        ]}
      />
      {tab === 'tours' && <ToursTab tours={data.tours} reload={reload} />}
      {tab === 'bookings' && <BookingsTab bookings={data.bookings} reload={reload} />}
      {tab === 'profile' && <ProfileForm initial={data.organiser} onSaved={reload} />}
    </Page>
  );
}
