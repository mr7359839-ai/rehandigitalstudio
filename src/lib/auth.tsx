import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch, setAuthToken } from './api.ts';
import type { StoreBootstrap, User } from '../types.ts';

interface AuthContextValue {
  user: User | null;
  loadingAuth: boolean;
  bootstrap: StoreBootstrap | null;
  authModalOpen: boolean;
  authRedirectTo: string | null;
  openAuthModal: (redirectTo?: string) => void;
  closeAuthModal: () => void;
  refreshUser: () => Promise<void>;
  refreshBootstrap: () => Promise<void>;
  setAuthenticatedSession: (user: User, token: string) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue>({
  user: null,
  loadingAuth: true,
  bootstrap: null,
  authModalOpen: false,
  authRedirectTo: null,
  openAuthModal: () => {},
  closeAuthModal: () => {},
  refreshUser: async () => {},
  refreshBootstrap: async () => {},
  setAuthenticatedSession: () => {},
  logout: async () => {},
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loadingAuth, setLoadingAuth] = useState(true);
  const [bootstrap, setBootstrap] = useState<StoreBootstrap | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authRedirectTo, setAuthRedirectTo] = useState<string | null>(null);

  const refreshBootstrap = useCallback(async () => {
    try {
      const data = await apiFetch<StoreBootstrap>('/api/store/bootstrap');
      setBootstrap(data);
    } catch {
      // Keep existing state on transient errors
    }
  }, []);

  const refreshUser = useCallback(async () => {
    try {
      const data = await apiFetch<{ user: User }>('/api/auth/me');
      setUser(data.user);
    } catch {
      setUser(null);
    } finally {
      setLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    refreshBootstrap();
    refreshUser();
  }, [refreshBootstrap, refreshUser]);

  const setAuthenticatedSession = useCallback((nextUser: User, token: string) => {
    setAuthToken(token);
    setUser(nextUser);
    setLoadingAuth(false);
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    setAuthToken(null);
    setUser(null);
  }, []);

  const openAuthModal = useCallback((redirectTo?: string) => {
    setAuthRedirectTo(redirectTo || null);
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
    setAuthRedirectTo(null);
  }, []);

  return (
    <AuthContext.Provider
      value={{
        user,
        loadingAuth,
        bootstrap,
        authModalOpen,
        authRedirectTo,
        openAuthModal,
        closeAuthModal,
        refreshUser,
        refreshBootstrap,
        setAuthenticatedSession,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
