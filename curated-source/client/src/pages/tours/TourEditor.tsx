import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Page } from '../../components/Layout';
import { MediaUploader } from '../../components/MediaUploader';
import { AgreeCheckbox } from '../../components/AgreeCheckbox';
import { ErrorNote, Field, Notice, Spinner } from '../../components/ui';
import { api } from '../../lib/api';
import { COUNTRIES, money } from '../../lib/format';
import { useDocumentTitle, usePlatformConfig } from '../../lib/hooks';
import type { Media, Tour } from '../../lib/types';

const blank = { title: '', city: '', country: 'IN', startDate: '', endDate: '', price: '', seats: '10', summary: '', itinerary: '', included: '', excluded: '', terms: '' };

export default function TourEditor() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { tourBookingFeeRate } = usePlatformConfig();
  useDocumentTitle(id ? 'Edit tour' : 'New tour');
  const [f, setF] = useState(blank);
  const [media, setMedia] = useState<Media[]>([]);
  const [inclusive, setInclusive] = useState(false);
  const [loaded, setLoaded] = useState(!id);
  const [status, setStatus] = useState<Tour['status'] | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!id) return;
    api<{ tour: Tour }>(`/tours/manage/${id}`).then(({ tour: t }) => {
      setF({ title: t.title, city: t.city, country: t.country, startDate: t.startDate, endDate: t.endDate, price: String(t.priceCents / 100), seats: String(t.seats), summary: t.summary, itinerary: t.itinerary, included: t.included, excluded: t.excluded, terms: t.terms });
      setMedia(t.media);
      setStatus(t.status);
      setInclusive(true);
      setLoaded(true);
    }, setError);
  }, [id]);
  if (!loaded) return error ? <Page className="py-20"><ErrorNote error={error} /></Page> : <Spinner />;

  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const priceCents = Math.round(Number(f.price || 0) * 100);
  const fee = Math.round(priceCents * tourBookingFeeRate);

  const save = async (submit: boolean) => {
    setBusy(true);
    setError(null);
    try {
      const body = { ...f, price: undefined, priceCents, seats: Number(f.seats), media, includesStayMealsLogistics: inclusive, submit };
      await api(id ? `/tours/manage/${id}` : '/tours/manage', { method: id ? 'PATCH' : 'POST', body });
      navigate('/organiser?tab=tours');
    } catch (err) {
      setError(err);
      setBusy(false);
    }
  };

  return (
    <Page className="py-12">
      <Link to="/organiser" className="text-[11px] uppercase tracking-[0.2em] text-faint hover:text-gold">← Organiser dashboard</Link>
      <h1 className="mb-10 mt-4 text-5xl">{id ? 'Edit tour' : 'New tour'}</h1>
      {status === 'approved' && <div className="mb-6 max-w-4xl"><Notice>Changes to a live tour are reviewed again before they appear. Once people have booked, the dates, place and price are fixed.</Notice></div>}
      <form className="grid max-w-4xl gap-5 sm:grid-cols-2" onSubmit={(e) => (e.preventDefault(), save(true))}>
        <div className="sm:col-span-2"><Field label="Tour title"><input value={f.title} onChange={set('title')} className="field" required minLength={4} placeholder="e.g. Watercolours of the Kerala Backwaters" /></Field></div>
        <Field label="City or region"><input value={f.city} onChange={set('city')} className="field" required /></Field>
        <Field label="Country"><select value={f.country} onChange={set('country')} className="field">{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
        <Field label="Start date"><input type="date" value={f.startDate} onChange={set('startDate')} className="field" required /></Field>
        <Field label="End date"><input type="date" value={f.endDate} onChange={set('endDate')} className="field" required /></Field>
        <Field label="Your price per person (USD)" hint={priceCents ? `Shown to participants as ${money(priceCents + fee)}: your ${money(priceCents)} + ${money(fee)} Curated Art booking fee. You collect ${money(priceCents)} at the destination.` : 'The amount you collect from each participant at the destination.'}>
          <input value={f.price} onChange={set('price')} className="field" inputMode="decimal" required />
        </Field>
        <Field label="Places available"><input type="number" min={1} max={200} value={f.seats} onChange={set('seats')} className="field" required /></Field>
        <div className="sm:col-span-2"><Field label="Short summary" hint="One or two sentences shown at the top of the tour page."><textarea value={f.summary} onChange={set('summary')} rows={2} maxLength={400} className="field" /></Field></div>
        <div className="sm:col-span-2"><Field label="Itinerary" hint="Day by day: places, workshops, subjects."><textarea value={f.itinerary} onChange={set('itinerary')} rows={8} className="field" placeholder={'Day 1: Arrive in Kochi, welcome dinner\nDay 2: Morning workshop on light and water…'} /></Field></div>
        <Field label="Included (one per line)"><textarea value={f.included} onChange={set('included')} rows={5} className="field" required placeholder={'Hotel (twin room)\nAll meals\nLocal transport and transfers\nWorkshop materials'} /></Field>
        <Field label="Not included (one per line)"><textarea value={f.excluded} onChange={set('excluded')} rows={5} className="field" placeholder={'International flights\nVisa\nTravel insurance'} /></Field>
        <div className="sm:col-span-2"><Field label="Your payment and cancellation terms" hint="How participants pay you at the destination, and what happens if they or you cancel."><textarea value={f.terms} onChange={set('terms')} rows={4} className="field" required minLength={20} /></Field></div>
        <div className="sm:col-span-2">
          <span className="label">Photos</span>
          <MediaUploader value={media} onChange={setMedia} endpoint="/tours/uploads" />
        </div>
        <div className="sm:col-span-2">
          <AgreeCheckbox checked={inclusive} onChange={setInclusive}>
            I confirm that the price includes accommodation, meals and local logistics at the destination, as Curated Art advertises for all painting tours, and that I
            hold all licences and permissions this tour needs under the <Link to="/legal/organiser-agreement" target="_blank">Tour Organiser Agreement</Link>.
          </AgreeCheckbox>
        </div>
        <div className="flex flex-wrap gap-3 sm:col-span-2">
          <ErrorNote error={error} />
          <button className="btn-gold" disabled={busy || !inclusive}>{busy ? 'Saving…' : 'Submit for review'}</button>
          <button type="button" onClick={() => save(false)} className="btn-ghost" disabled={busy}>Save as draft</button>
        </div>
      </form>
    </Page>
  );
}
