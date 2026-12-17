import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { apiKey, getSession, type ApiError, type Session } from '../api';
import { useResource } from '../hooks/useResource';

interface SessionContextValue {
  session?: Session;
  error?: ApiError;
  loading: boolean;
  /** Changes with the key, so that nothing loaded with the old one stays on screen. */
  version: number;
  hasKey: boolean;
  setKey: (key: string) => void;
  reload: () => void;
  /** Creates datasets, experiments and MCP profiles, and cancels experiments. */
  canWrite: boolean;
  /** Sees datasets and MCP profiles. Other keys only see experiments. */
  canRead: boolean;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const { data, error, loading, reload } = useResource(
    `session:${version}`,
    getSession,
  );
  const setKey = useCallback((key: string) => {
    if (key) apiKey.set(key);
    else apiKey.clear();
    setVersion((value) => value + 1);
  }, []);

  const value = useMemo<SessionContextValue>(() => {
    // A refresh that fails with 401 means that the old session is over.
    const session = error?.status === 401 ? undefined : data;
    const has = (role: string) => Boolean(session?.roles.includes(role));
    return {
      session,
      error,
      loading,
      version,
      hasKey: Boolean(apiKey.get()),
      setKey,
      reload,
      canWrite: has('author') && !session.readOnlyProxy,
      canRead: has('author') || has('reader'),
    };
  }, [data, error, loading, version, setKey, reload]);

  return (
    <SessionContext.Provider value={value}>{children}</SessionContext.Provider>
  );
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used within SessionProvider');
  return context;
}
