import { useState } from 'react';
import { startAuthentication, startRegistration, type PublicKeyCredentialCreationOptionsJSON, type PublicKeyCredentialRequestOptionsJSON } from '@simplewebauthn/browser';
import { ArrowLeft, Fingerprint, KeyRound, Link2, ShieldCheck } from 'lucide-react';
import { ApiError, api } from '@/data/api';
import { setPrefs } from '@/data/settings';
import { Button, Notice } from '@/components/ui/primitives';
import { Field, Input } from '@/components/ui/form';
import { Logo } from './Brand';
import { afterSignIn, enterDemo } from './session';

function deviceLabel() {
  const ua = navigator.userAgent;
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/iPad/.test(ua)) return 'iPad';
  if (/Windows/.test(ua)) return 'Windows PC';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Android/.test(ua)) return 'Android';
  return 'Device';
}

function explain(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === 'enrolment_not_allowed') return 'That setup token or device code was not accepted.';
    if (err.code === 'rate_limited') return 'Too many attempts. Wait a few minutes and try again.';
    if (err.code === 'auth_not_configured') return 'The server is missing RP_ID / APP_ORIGIN configuration. See INSTALLATION.md.';
    if (err.code === 'unknown_credential') return 'This passkey is not registered for this ZONA. Use "Add this device" with a code from a signed-in device.';
    return err.message || err.code;
  }
  if (err instanceof Error && err.name === 'NotAllowedError') return 'The passkey prompt was cancelled or timed out.';
  if (err instanceof Error && err.name === 'InvalidStateError') return 'This device already has a passkey for ZONA. Use “Sign in with passkey”.';
  return err instanceof Error ? err.message : 'Something went wrong.';
}

export function AuthScreen({ setupRequired, message }: { setupRequired: boolean; message?: string }) {
  const [mode, setMode] = useState<'signin' | 'setup' | 'link'>(setupRequired ? 'setup' : 'signin');
  const [token, setToken] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const signIn = async () => {
    setBusy(true);
    setError(null);
    try {
      const { challengeId, options } = await api.post<{ challengeId: string; options: PublicKeyCredentialRequestOptionsJSON }>('/api/auth/login/options');
      const response = await startAuthentication({ optionsJSON: options });
      await api.post('/api/auth/login/verify', { challengeId, response });
      await afterSignIn();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  const register = async (kind: 'setup' | 'link') => {
    setBusy(true);
    setError(null);
    try {
      const { challengeId, options } = await api.post<{ challengeId: string; options: PublicKeyCredentialCreationOptionsJSON }>('/api/auth/register/options');
      const response = await startRegistration({ optionsJSON: options });
      await api.post('/api/auth/register/verify', {
        challengeId,
        response,
        deviceName: deviceLabel(),
        ...(kind === 'setup' ? { setupToken: token.trim() } : { linkCode: token.trim() }),
      });
      setPrefs({ lastAuthenticated: true });
      await afterSignIn();
    } catch (e) {
      setError(explain(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="app-glow flex min-h-dvh items-center justify-center px-5 py-10">
      <div className="w-full max-w-[400px] animate-rise">
        <div className="mb-7 flex flex-col items-center text-center">
          <Logo size={52} />
          <h1 className="mt-5 text-[24px] font-semibold tracking-[-0.03em]">{mode === 'signin' ? 'Sign in to ZONA' : mode === 'setup' ? 'Secure your ZONA' : 'Add this device'}</h1>
          <p className="mt-2 text-[13.5px] leading-relaxed text-muted">
            {mode === 'signin'
              ? 'Use the passkey on this device — Windows Hello, Face ID or Touch ID.'
              : mode === 'setup'
                ? 'Create the owner passkey. Enter the setup token you configured on the server.'
                : 'On a device that is already signed in, open Settings → Security → Link a device, then enter the code here.'}
          </p>
        </div>
        <div className="panel flex flex-col gap-4 p-5">
          {message ? <Notice tone="warn">{message}</Notice> : null}
          {error ? <Notice tone="neg">{error}</Notice> : null}
          {mode === 'signin' ? (
            <Button variant="primary" size="lg" icon={Fingerprint} loading={busy} onClick={() => void signIn()}>
              Sign in with passkey
            </Button>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void register(mode);
              }}
              className="flex flex-col gap-4"
            >
              <Field label={mode === 'setup' ? 'Setup token' : 'Device code'} hint={mode === 'setup' ? 'The SETUP_TOKEN secret from your deployment.' : 'Valid for 10 minutes, single use.'}>
                <Input value={token} onChange={(e) => setToken(e.target.value)} autoComplete="one-time-code" autoCapitalize="characters" spellCheck={false} placeholder={mode === 'setup' ? 'Paste token' : 'XXXXX-XXXXX'} required />
              </Field>
              <Button type="submit" variant="primary" size="lg" icon={KeyRound} loading={busy} disabled={!token.trim()}>
                Create passkey on this device
              </Button>
            </form>
          )}
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-2 text-[12.5px]">
            {mode !== 'signin' && !setupRequired ? (
              <button type="button" className="inline-flex items-center gap-1 text-muted hover:text-fg" onClick={() => setMode('signin')}>
                <ArrowLeft size={13} /> Back to sign in
              </button>
            ) : null}
            {mode === 'signin' ? (
              <button type="button" className="inline-flex items-center gap-1 text-muted hover:text-fg" onClick={() => setMode('link')}>
                <Link2 size={13} /> Add this device
              </button>
            ) : null}
            {mode !== 'setup' ? (
              <button type="button" className="inline-flex items-center gap-1 text-muted hover:text-fg" onClick={() => setMode('setup')}>
                <ShieldCheck size={13} /> Use setup token
              </button>
            ) : null}
          </div>
        </div>
        <div className="mt-5 text-center">
          <button type="button" className="text-[12.5px] text-faint hover:text-muted" onClick={() => void enterDemo()}>
            Explore the demo instead
          </button>
        </div>
      </div>
    </div>
  );
}
