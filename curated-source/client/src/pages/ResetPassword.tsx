import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Page } from '../components/Layout';
import { ErrorNote, Field } from '../components/ui';
import { api, tokenStore } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useDocumentTitle } from '../lib/hooks';

/** Opened from the reset email: the one-time token is in the URL fragment (#token=…). */
export default function ResetPassword() {
  useDocumentTitle('Choose a new password');
  const { refresh } = useAuth();
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(window.location.hash.slice(1)).get('token'));
  // Once the page is on screen, take the token out of the address bar and history.
  useEffect(() => {
    if (window.location.hash) window.history.replaceState(null, '', window.location.pathname);
  }, []);
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  if (!token) {
    return (
      <Page className="flex min-h-[60vh] items-center justify-center py-16">
        <div className="w-full max-w-md space-y-6 text-center">
          <h1 className="text-4xl">This link is incomplete</h1>
          <p className="text-sm text-mute">Open the link from your email again, or ask for a new one.</p>
          <Link to="/forgot-password" className="btn-gold">Get a new link</Link>
        </div>
      </Page>
    );
  }

  return (
    <Page className="flex min-h-[75vh] items-center justify-center py-16">
      <div className="w-full max-w-md">
        <div className="eyebrow mb-4 text-center">Account recovery</div>
        <h1 className="mb-10 text-center text-5xl">New password</h1>
        <form
          className="space-y-5"
          onSubmit={async (e) => {
            e.preventDefault();
            if (password !== confirm) return setError('The two passwords do not match.');
            setBusy(true);
            setError(null);
            try {
              const r = await api<{ token: string; user: { role: string; permissions: string[] } }>('/auth/reset-password', { body: { token, password } });
              tokenStore.set(r.token);
              await refresh();
              navigate(r.user.permissions.includes('admin:access') ? '/admin' : r.user.role === 'seller' ? '/vendor' : '/gallery', { replace: true });
            } catch (err) {
              setError(err);
              setBusy(false);
            }
          }}
        >
          <Field label="New password" hint="At least 8 characters (12 for admin accounts).">
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="field" autoComplete="new-password" required minLength={8} />
          </Field>
          <Field label="Repeat new password">
            <input type="password" value={confirm} onChange={(e) => setConfirm(e.target.value)} className="field" autoComplete="new-password" required minLength={8} />
          </Field>
          <ErrorNote error={error} />
          <button className="btn-gold w-full" disabled={busy}>{busy ? 'Saving…' : 'Save new password and sign in'}</button>
          <p className="text-xs text-faint">This signs you out on every other device.</p>
        </form>
        <p className="mt-6 text-center text-sm text-mute">
          Link expired? <Link to="/forgot-password" className="text-gold hover:underline">Get a new one</Link>
        </p>
      </div>
    </Page>
  );
}
