import { Link, useParams } from 'react-router-dom';
import { CalendarDays, ExternalLink, MapPin, Ticket } from 'lucide-react';
import { Page } from '../../components/Layout';
import { ShareButton } from '../../components/ShareButton';
import { Notice, Spinner } from '../../components/ui';
import NotFound from '../NotFound';
import { mediaUrl } from '../../lib/api';
import { countryName, dateRange } from '../../lib/format';
import { useApi, useDocumentTitle } from '../../lib/hooks';
import type { ArtEvent } from '../../lib/types';
import { EVENT_TYPE_LABEL } from './Events';

export default function EventPage() {
  const { slug } = useParams();
  const { data, loading, error } = useApi<{ event: ArtEvent }>(`/events/${slug}`);
  useDocumentTitle(data?.event.title);
  if (loading && !data) return <Spinner />;
  if (error || !data) return <NotFound />;
  const e = data.event;
  const where = [e.venue, e.city, countryName(e.country)].filter(Boolean).join(', ');

  return (
    <Page className="py-12">
      <Link to="/events" className="text-[11px] uppercase tracking-[0.2em] text-faint hover:text-gold">← All events</Link>
      {e.status && e.status !== 'approved' && <div className="mt-6"><Notice tone="warn">Preview: this event is {e.status}{e.reviewNote ? ` (${e.reviewNote})` : ''} and not public yet.</Notice></div>}
      <div className="mt-6 grid gap-12 lg:grid-cols-[1.2fr_1fr]">
        <div className="aspect-[4/3] overflow-hidden bg-ink-3">{e.imageUrl && <img src={mediaUrl(e.imageUrl)} alt="" className="h-full w-full object-cover" />}</div>
        <div className="space-y-6">
          <div>
            <div className="eyebrow">{EVENT_TYPE_LABEL[e.type]}</div>
            <h1 className="mt-3 text-4xl leading-tight sm:text-5xl">{e.title}</h1>
            {e.host && <p className="mt-2 text-mute">by {e.host}</p>}
          </div>
          <div className="space-y-2 border-y border-line py-5 text-sm text-mute">
            <div className="flex items-center gap-3"><CalendarDays size={15} className="text-gold" /> {dateRange(e.startDate, e.endDate)}</div>
            <div className="flex items-center gap-3"><MapPin size={15} className="text-gold" /> {where}</div>
            {e.ticketInfo && <div className="flex items-center gap-3"><Ticket size={15} className="text-gold" /> {e.ticketInfo}</div>}
          </div>
          <div className="flex flex-wrap gap-3">
            <a href={e.website} target="_blank" rel="noopener noreferrer nofollow" className="btn-gold">Official website <ExternalLink size={13} /></a>
            <a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(where)}`} target="_blank" rel="noopener noreferrer" className="btn-ghost">Map</a>
            <ShareButton path={`/events/${e.slug}`} title={e.title} text={`${dateRange(e.startDate, e.endDate)} · ${where}`} image={e.imageUrl} />
          </div>
          <p className="whitespace-pre-line leading-relaxed text-mute">{e.description}</p>
          <p className="text-xs text-faint">Details provided by the organiser or our visitors. Please confirm dates, opening hours and tickets on the official website.</p>
        </div>
      </div>
    </Page>
  );
}
