import { Link } from 'react-router-dom';
import { ArrowRight, BedDouble, Brush, CalendarDays, Compass, MapPin, Mountain, Users } from 'lucide-react';
import { Page } from '../../components/Layout';
import { Empty, SectionHeading, Spinner } from '../../components/ui';
import { mediaUrl } from '../../lib/api';
import { countryName, dateRange, money, nights } from '../../lib/format';
import { useApi, useDocumentTitle, usePlatformConfig } from '../../lib/hooks';
import type { Tour } from '../../lib/types';

const POINTS = [
  { icon: Compass, title: 'Travel with experts', text: 'Small groups led by working artists who know every viewpoint, every light and every local story.' },
  { icon: Brush, title: 'Learn in live workshops', text: 'Hands-on sessions each day: technique, composition and colour, taught at your easel.' },
  { icon: Mountain, title: 'Paint nature and life', text: 'Rivers, mountains, markets, temples and still life: the subjects are all around you.' },
  { icon: Users, title: 'Meet other art lovers', text: 'Share meals, critiques and sketchbooks with people who love art as much as you do.' },
  { icon: BedDouble, title: 'Hotel, meals and logistics included', text: 'Your stay, meals and local travel at the destination are arranged and included in the tour price.' },
];

export function TourCard({ tour }: { tour: Tour }) {
  const cover = tour.media[0];
  return (
    <Link to={`/tours/${tour.slug}`} className="group block border border-line transition-colors hover:border-gold/40">
      <div className="aspect-[4/3] overflow-hidden bg-ink-3">
        {cover && <img src={mediaUrl(cover.url)} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-700 group-hover:scale-105" />}
      </div>
      <div className="space-y-3 p-5">
        <div className="flex items-center gap-2 text-[10px] uppercase tracking-[0.2em] text-faint">
          <MapPin size={11} /> {tour.city}, {countryName(tour.country)}
        </div>
        <h3 className="font-serif text-2xl leading-tight transition-colors group-hover:text-gold">{tour.title}</h3>
        <div className="flex items-center gap-2 text-sm text-mute">
          <CalendarDays size={13} /> {dateRange(tour.startDate, tour.endDate)} · {nights(tour.startDate, tour.endDate)} nights
        </div>
        <div className="flex items-end justify-between gap-3 border-t border-line pt-3">
          <div>
            <div className="text-[10px] uppercase tracking-[0.2em] text-faint">Per person</div>
            <div className="font-serif text-2xl text-gold">{money(tour.totalCents, tour.currency)}</div>
          </div>
          <div className="text-right text-xs text-mute">
            Book for <span className="text-bone">{money(tour.feeCents, tour.currency)}</span>
            <div className="text-faint">{tour.seatsLeft > 0 ? `${tour.seatsLeft} place${tour.seatsLeft === 1 ? '' : 's'} left` : 'Fully booked'}</div>
          </div>
        </div>
      </div>
    </Link>
  );
}

export default function Tours() {
  useDocumentTitle('Painting tours');
  const { data, loading } = useApi<{ tours: Tour[] }>('/tours');
  const { tourBookingFeeRate } = usePlatformConfig();
  const pct = Math.round(tourBookingFeeRate * 100);
  const hero = data?.tours.find((t) => t.media[0]);

  return (
    <>
      <section className="relative -mt-20 flex min-h-[78vh] items-end overflow-hidden">
        {hero && <img src={mediaUrl(hero.media[0].url)} alt="" className="absolute inset-0 h-full w-full object-cover opacity-45" />}
        <div className="absolute inset-0 bg-gradient-to-t from-ink via-ink/60 to-ink/20" />
        <Page className="relative pb-20 pt-40">
          <div className="eyebrow mb-5">Painting tours</div>
          <h1 className="max-w-4xl text-5xl leading-[1.05] sm:text-7xl">
            Travel with experts. <span className="italic text-gold">Paint the world.</span>
          </h1>
          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-mute">
            Live workshops in extraordinary places, small groups of fellow art lovers, and your stay, meals and local logistics taken care of.
          </p>
          <div className="mt-10 flex flex-wrap items-center gap-5">
            <a href="#tours" className="btn-gold">See the tours <ArrowRight size={14} /></a>
            <div className="border border-gold/40 bg-ink/60 px-5 py-3 text-sm backdrop-blur">
              <span className="font-serif text-xl text-gold">Book now for only {pct}%</span>
              <span className="ml-2 text-mute">· the rest is paid at the destination</span>
            </div>
          </div>
        </Page>
      </section>

      <Page className="py-20">
        <div className="grid gap-px border border-line bg-line sm:grid-cols-2 lg:grid-cols-5">
          {POINTS.map(({ icon: Icon, title, text }) => (
            <div key={title} className="bg-ink p-7">
              <Icon size={24} strokeWidth={1.1} className="text-gold" />
              <h3 className="mt-5 font-serif text-2xl leading-tight">{title}</h3>
              <p className="mt-3 text-sm leading-relaxed text-mute">{text}</p>
            </div>
          ))}
        </div>
      </Page>

      <Page className="pb-24" >
        <div id="tours" className="scroll-mt-28">
          <SectionHeading eyebrow="Upcoming" title="Choose your journey" />
          {loading ? (
            <Spinner />
          ) : data?.tours.length ? (
            <div className="grid gap-8 sm:grid-cols-2 lg:grid-cols-3">{data.tours.map((t) => <TourCard key={t.id} tour={t} />)}</div>
          ) : (
            <Empty title="New tours are being prepared">The first journeys will be announced here soon. Check back, or ask us at support@curated-art.shop.</Empty>
          )}
        </div>

        <div className="mt-24 grid gap-10 border-t border-line pt-16 lg:grid-cols-3">
          <div>
            <div className="eyebrow mb-3">How booking works</div>
            <h2 className="text-4xl leading-tight">Secure your place for {pct}%</h2>
          </div>
          <ol className="space-y-5 text-sm leading-relaxed text-mute lg:col-span-2">
            <li><span className="mr-3 font-serif text-xl text-gold">1</span>Choose a tour. The price shown is the full price per person.</li>
            <li><span className="mr-3 font-serif text-xl text-gold">2</span>Pay only {pct}% online to book. The organiser confirms your place, usually within 3 working days.</li>
            <li><span className="mr-3 font-serif text-xl text-gold">3</span>Pay the rest to the organiser at the destination. If the organiser declines or cancels, your booking payment is refunded in full.</li>
          </ol>
        </div>

        <div className="mt-20 flex flex-wrap items-center justify-between gap-6 border border-line p-8">
          <div>
            <h3 className="font-serif text-3xl">Do you run painting tours?</h3>
            <p className="mt-2 text-sm text-mute">List your tours on Curated Art and reach collectors and art lovers worldwide.</p>
          </div>
          <Link to="/organiser" className="btn-outline">List your tour</Link>
        </div>
      </Page>
    </>
  );
}
