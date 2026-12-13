import { useState } from 'react';
import { Link } from 'react-router-dom';
import { CalendarDays, ExternalLink, MapPin, Plus } from 'lucide-react';
import { Page } from '../../components/Layout';
import { Empty, Spinner } from '../../components/ui';
import { mediaUrl } from '../../lib/api';
import { countryName, dateRange } from '../../lib/format';
import { useApi, useDocumentTitle } from '../../lib/hooks';
import type { ArtEvent } from '../../lib/types';

export const EVENT_TYPE_LABEL: Record<ArtEvent['type'], string> = {
  fair: 'Art fair',
  expo: 'Expo',
  biennale: 'Biennale',
  exhibition: 'Exhibition',
  festival: 'Festival',
  auction: 'Auction',
  other: 'Event',
};

const happeningNow = (e: ArtEvent) => {
  const t = new Date().toISOString().slice(0, 10);
  return e.startDate <= t && e.endDate >= t;
};

function EventCard({ e }: { e: ArtEvent }) {
  return (
    <Link to={`/events/${e.slug}`} className="group grid gap-5 border border-line p-4 transition-colors hover:border-gold/40 sm:grid-cols-[200px_1fr]">
      <div className="aspect-[4/3] overflow-hidden bg-ink-3">
        {e.imageThumbUrl && <img src={mediaUrl(e.imageThumbUrl)} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />}
      </div>
      <div className="min-w-0 py-1">
        <div className="flex flex-wrap items-center gap-3 text-[10px] uppercase tracking-[0.2em]">
          <span className="text-gold">{EVENT_TYPE_LABEL[e.type]}</span>
          {happeningNow(e) && <span className="border border-ok/50 px-1.5 py-0.5 text-ok">On now</span>}
        </div>
        <h3 className="mt-2 font-serif text-2xl leading-tight transition-colors group-hover:text-gold">{e.title}</h3>
        <div className="mt-2 space-y-1 text-sm text-mute">
          <div className="flex items-center gap-2"><CalendarDays size={13} /> {dateRange(e.startDate, e.endDate)}</div>
          <div className="flex items-center gap-2"><MapPin size={13} /> {[e.venue, e.city, countryName(e.country)].filter(Boolean).join(', ')}</div>
        </div>
        <p className="mt-3 line-clamp-2 text-sm text-faint">{e.description}</p>
      </div>
    </Link>
  );
}

export default function Events() {
  useDocumentTitle('Art events worldwide');
  const [country, setCountry] = useState('');
  const [type, setType] = useState('');
  const [q, setQ] = useState('');
  const qs = new URLSearchParams({ ...(country && { country }), ...(type && { type }), ...(q.trim() && { q: q.trim() }) }).toString();
  const { data, loading } = useApi<{ events: ArtEvent[]; countries: string[] }>(`/events${qs ? `?${qs}` : ''}`);

  return (
    <Page className="py-12">
      <div className="mb-10 flex flex-wrap items-end justify-between gap-6">
        <div>
          <div className="eyebrow mb-3">Events</div>
          <h1 className="text-5xl sm:text-6xl">Art fairs &amp; expos worldwide</h1>
          <p className="mt-4 max-w-2xl text-mute">Fairs, biennales, exhibitions and festivals around the world, gathered in one calendar.</p>
        </div>
        <Link to="/events/submit" className="btn-outline"><Plus size={14} /> Submit an event</Link>
      </div>

      <div className="mb-8 flex flex-wrap gap-3">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or city" className="field max-w-xs" aria-label="Search events" />
        <select value={country} onChange={(e) => setCountry(e.target.value)} className="field max-w-[220px]" aria-label="Country">
          <option value="">All countries</option>
          {(data?.countries ?? []).map((c) => <option key={c} value={c}>{countryName(c)}</option>)}
        </select>
        <select value={type} onChange={(e) => setType(e.target.value)} className="field max-w-[200px]" aria-label="Type of event">
          <option value="">All types</option>
          {Object.entries(EVENT_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
        </select>
      </div>

      {loading && !data ? (
        <Spinner />
      ) : data?.events.length ? (
        <div className="grid gap-5 lg:grid-cols-2">{data.events.map((e) => <EventCard key={e.id} e={e} />)}</div>
      ) : (
        <Empty title={qs ? 'No events match' : 'The calendar is being filled'}>
          {qs ? 'Try another country or type.' : <>Know an art fair or expo? <Link to="/events/submit" className="text-gold">Submit it</Link>.</>}
        </Empty>
      )}
      <p className="mt-12 flex items-center gap-2 text-xs text-faint">
        <ExternalLink size={12} /> Event details come from organisers and our visitors. Always check dates and tickets on the event’s official website.
      </p>
    </Page>
  );
}
