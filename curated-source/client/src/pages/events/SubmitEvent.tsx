import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../../components/Layout';
import { MediaUploader } from '../../components/MediaUploader';
import { ErrorNote, Field, Notice, Spinner, StatusPill } from '../../components/ui';
import { api } from '../../lib/api';
import { COUNTRIES, dateRange } from '../../lib/format';
import { useApi, useDocumentTitle } from '../../lib/hooks';
import type { ArtEvent, Media } from '../../lib/types';
import { EVENT_TYPE_LABEL } from './Events';

const blank = { title: '', type: 'fair', host: '', venue: '', city: '', country: 'IN', startDate: '', endDate: '', website: 'https://', ticketInfo: '', description: '' };

export default function SubmitEvent() {
  useDocumentTitle('Submit an event');
  const mine = useApi<{ events: ArtEvent[] }>('/events/mine');
  const [f, setF] = useState(blank);
  const [image, setImage] = useState<Media[]>([]);
  const [editing, setEditing] = useState<number | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const [done, setDone] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });

  const edit = (e: ArtEvent) => {
    setEditing(e.id);
    setF({ title: e.title, type: e.type, host: e.host, venue: e.venue, city: e.city, country: e.country, startDate: e.startDate, endDate: e.endDate, website: e.website, ticketInfo: e.ticketInfo, description: e.description });
    setImage(e.imageUrl ? [{ kind: 'image', url: e.imageUrl, thumbUrl: e.imageThumbUrl ?? e.imageUrl, width: null, height: null }] : []);
    setDone(false);
    window.scrollTo(0, 0);
  };
  const remove = async (e: ArtEvent) => {
    if (!window.confirm(`Delete “${e.title}”?`)) return;
    await api(`/events/mine/${e.id}`, { method: 'DELETE' });
    mine.reload();
  };

  return (
    <Page className="py-12">
      <Link to="/events" className="text-[11px] uppercase tracking-[0.2em] text-faint hover:text-gold">← All events</Link>
      <h1 className="mb-3 mt-4 text-5xl">{editing ? 'Update your event' : 'Submit an art event'}</h1>
      <p className="mb-10 max-w-2xl text-mute">Art fairs, expos, biennales, exhibitions and festivals anywhere in the world. Our team checks each submission before it appears in the calendar.</p>
      {done && <div className="mb-8 max-w-4xl"><Notice tone="ok">Thank you! Your event has been sent for review. You can follow its status below.</Notice></div>}
      <form
        className="grid max-w-4xl gap-5 sm:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setError(null);
          try {
            const body = { ...f, imageUrl: image[0]?.url ?? null, imageThumbUrl: image[0]?.thumbUrl ?? null };
            await api(editing ? `/events/mine/${editing}` : '/events', { method: editing ? 'PATCH' : 'POST', body });
            setF(blank);
            setImage([]);
            setEditing(null);
            setDone(true);
            mine.reload();
          } catch (err) {
            setError(err);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="sm:col-span-2"><Field label="Event name"><input value={f.title} onChange={set('title')} className="field" required minLength={4} placeholder="e.g. India Art Fair 2027" /></Field></div>
        <Field label="Type"><select value={f.type} onChange={set('type')} className="field">{Object.entries(EVENT_TYPE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></Field>
        <Field label="Organised by (optional)"><input value={f.host} onChange={set('host')} className="field" /></Field>
        <Field label="Venue (optional)"><input value={f.venue} onChange={set('venue')} className="field" /></Field>
        <Field label="City"><input value={f.city} onChange={set('city')} className="field" required /></Field>
        <Field label="Country"><select value={f.country} onChange={set('country')} className="field">{COUNTRIES.map(([c, n]) => <option key={c} value={c}>{n}</option>)}</select></Field>
        <Field label="Tickets (optional)"><input value={f.ticketInfo} onChange={set('ticketInfo')} className="field" placeholder="Free entry / tickets from €20" /></Field>
        <Field label="Starts"><input type="date" value={f.startDate} onChange={set('startDate')} className="field" required /></Field>
        <Field label="Ends"><input type="date" value={f.endDate} onChange={set('endDate')} className="field" required /></Field>
        <div className="sm:col-span-2"><Field label="Official website"><input type="url" value={f.website} onChange={set('website')} className="field" required /></Field></div>
        <div className="sm:col-span-2"><Field label="About the event"><textarea value={f.description} onChange={set('description')} rows={5} className="field" required minLength={30} /></Field></div>
        <div className="sm:col-span-2">
          <span className="label">Image (optional)</span>
          <MediaUploader value={image} onChange={(m) => setImage(m.slice(-1))} endpoint="/events/uploads" />
          <p className="mt-2 text-xs text-faint">Only upload images you own or have permission to use (for example the event’s official press image).</p>
        </div>
        <div className="flex flex-wrap gap-3 sm:col-span-2">
          <ErrorNote error={error} />
          <button className="btn-gold" disabled={busy}>{busy ? 'Sending…' : editing ? 'Save and send for review' : 'Submit for review'}</button>
          {editing && <button type="button" className="btn-ghost" onClick={() => (setEditing(null), setF(blank), setImage([]))}>Cancel editing</button>}
        </div>
      </form>

      <h2 className="mb-5 mt-16 text-3xl">Your submissions</h2>
      {!mine.data ? <Spinner /> : !mine.data.events.length ? <p className="text-sm text-faint">Nothing submitted yet.</p> : (
        <div className="max-w-4xl space-y-3">
          {mine.data.events.map((e) => (
            <div key={e.id} className="card flex flex-wrap items-center gap-4 p-4">
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-3"><StatusPill status={e.status ?? 'pending'} /><span className="font-serif text-xl">{e.title}</span></div>
                <div className="mt-1 text-xs text-faint">{dateRange(e.startDate, e.endDate)} · {e.city}{e.reviewNote ? ` · Note: ${e.reviewNote}` : ''}</div>
              </div>
              <div className="space-x-4 text-[10px] uppercase tracking-[0.18em]">
                <Link to={`/events/${e.slug}`} className="text-mute hover:text-gold">View</Link>
                <button onClick={() => edit(e)} className="uppercase text-mute hover:text-gold">Edit</button>
                <button onClick={() => remove(e)} className="uppercase text-mute hover:text-bad">Delete</button>
              </div>
            </div>
          ))}
        </div>
      )}
    </Page>
  );
}
