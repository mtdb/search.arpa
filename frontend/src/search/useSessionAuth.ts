import type { FormEvent } from "react";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import type { Session } from "./types";

export function useSessionAuth() {
  const [session, setSession] = useState<Session | null>(null);
  const [secret, setSecret] = useState("");
  const [loginError, setLoginError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .session()
      .then((value) => active && setSession(value))
      .catch(
        () => active && setSession({ authenticated: false, csrf_token: null }),
      );
    return () => {
      active = false;
    };
  }, []);

  const login = useCallback(
    async (event: FormEvent<HTMLFormElement>) => {
      event.preventDefault();
      setLoginError(null);
      try {
        await api.login(secret);
        setSession(await api.session());
        setSecret("");
      } catch (reason) {
        setLoginError(
          reason instanceof Error ? reason.message : "Sign-in failed.",
        );
      }
    },
    [secret],
  );

  return { session, setSession, secret, setSecret, loginError, login };
}
