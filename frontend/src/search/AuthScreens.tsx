import type { FormEvent } from "react";

export function LoadingScreen() {
  return (
    <main className="home">
      <Wordmark />
      <p className="quiet">Loading local session…</p>
    </main>
  );
}

export function LoginScreen({
  secret,
  error,
  onSecretChange,
  onSubmit,
}: {
  secret: string;
  error: string | null;
  onSecretChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
  return (
    <main className="home">
      <Wordmark />
      <form className="login-form" onSubmit={onSubmit}>
        <label className="sr-only" htmlFor="secret">
          Local sign-in secret
        </label>
        <input
          id="secret"
          autoComplete="current-password"
          type="password"
          placeholder="Local sign-in secret"
          value={secret}
          onChange={(event) => onSecretChange(event.target.value)}
          required
        />
        <button type="submit">Sign in</button>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </form>
      <p className="quiet">Private. Local. Yours.</p>
    </main>
  );
}

function Wordmark() {
  return (
    <div className="wordmark">
      search<span>.arpa</span>
    </div>
  );
}
