import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api, setAuthToken, setUnauthorizedHandler } from './api';
import { storage } from './storage';
import type { User } from './types';

const TOKEN_KEY = 'moneymap.token';

interface AuthState {
  ready: boolean;
  user: User | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (name: string, email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const signOut = useCallback(async () => {
    setAuthToken(null);
    setUser(null);
    queryClient.clear();
    await storage.remove(TOKEN_KEY);
  }, [queryClient]);

  useEffect(() => {
    setUnauthorizedHandler(() => void signOut());
    (async () => {
      const token = await storage.get(TOKEN_KEY);
      if (token) {
        setAuthToken(token);
        try {
          const me = await api<{ user: User }>('/me');
          setUser(me.user);
        } catch {
          setAuthToken(null);
          await storage.remove(TOKEN_KEY);
        }
      }
      setReady(true);
    })();
    return () => setUnauthorizedHandler(null);
  }, [signOut]);

  const accept = useCallback(async ({ token, user }: { token: string; user: User }) => {
    setAuthToken(token);
    await storage.set(TOKEN_KEY, token);
    queryClient.clear();
    setUser(user);
  }, [queryClient]);

  const value = useMemo<AuthState>(
    () => ({
      ready,
      user,
      signIn: async (email, password) => accept(await api('/auth/login', { body: { email, password } })),
      signUp: async (name, email, password) => accept(await api('/auth/register', { body: { name, email, password } })),
      signOut,
    }),
    [ready, user, accept, signOut],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
