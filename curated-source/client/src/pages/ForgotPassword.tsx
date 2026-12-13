import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Page } from '../components/Layout';
import { ErrorNote, Field, Notice } from '../components/ui';
import { api } from '../lib/api';
import { useDocumentTitle } from '../lib/hooks';

export default function ForgotPassword() {
  useDocumentTitle('Forgot password');
  const [email, setEmail] = useState('');
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);

  return (
    <Page className="flex min-h-[75vh] items-center justify-center py-16">
      <div className="w-full max-w-md">
        <div className="eyebrow mb-4 text-center">Account recovery</div>
        <h1 className="mb-4 text-center text-5xl">Forgot password</h1>
        {sent ? (
          <div className="space-y-6">
            <Notice tone="ok">
              If an account exists for <strong>{email}</strong>, we have sent it a link to choose a new password. The link expires in 1 hour.
            </Notice>
            <p className="text-sm text-mute">Nothing arrived after a few minutes? Check your spam folder, or make sure you used the email you signed up with.</p>
            <button onClick={() => setSent(false)} className="btn-ghost w-full">Send another link</button>
          </div>
        ) : (
          <form
            className="space-y-5"
            onSubmit={async (e) => {
              e.preventDefault();
              setBusy(true);
              setError(null);
              try {
                await api('/auth/forgot-password', { body: { email } });
                setSent(true);
              } catch (err) {
                setError(err);
              } finally {
                setBusy(false);
              }
            }}
          >
            <p className="text-center text-sm text-mute">Enter the email address you use to sign in. We’ll email you a link to choose a new password.</p>
            <Field label="Email"><input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field" autoComplete="email" required /></Field>
            <ErrorNote error={error} />
            <button className="btn-gold w-full" disabled={busy}>{busy ? 'Sending…' : 'Email me a reset link'}</button>
          </form>
        )}
        <p className="mt-6 text-center text-sm text-mute">
          Remembered it? <Link to="/login" className="text-gold hover:underline">Back to sign in</Link>
        </p>
      </div>
    </Page>
  );
}
