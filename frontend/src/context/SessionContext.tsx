import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import { apiKey, getSession, type ApiError, type Session } from '../api';
import { useResource } from '../hooks/useResource';

export type RunAction = (run: {
  experimentId: string;
  runId: string;
  projectId?: string;
  target?: { kind: string; target: string };
  model: string;
  mode: 'internal' | 'external';
  reload: () => void;
}) => ReactNode;

interface SessionContextValue {
  runAction?: RunAction;
  session?: Session;
  hosted?: boolean;
  error?: ApiError;
  loading: boolean;
  /** Changes with the key, so that nothing loaded with the old one stays on screen. */
  version: number;
  hasKey: boolean;
  setKey: (key: string, remember?: boolean) => void;
  reload: () => void;
  /** Creates datasets, experiments and MCP profiles, and cancels experiments. */
  canWrite: boolean;
  /** Sees datasets and MCP profiles. Other keys only see experiments. */
  canRead: boolean;
}

const SessionContext = createContext<SessionContextValue | null>(null);

export function SessionProvider({ children }: { children: ReactNode }) {
  const [version, setVersion] = useState(0);
  const { data, error, loading, reload } = useResource(`session:${version}`, getSession);
  useEffect(() => {
    const refresh = () => {
      if (apiKey.refresh()) setVersion((value) => value + 1);
    };
    window.addEventListener('storage', refresh);
    window.addEventListener('pageshow', refresh);
    refresh();
    return () => {
      window.removeEventListener('storage', refresh);
      window.removeEventListener('pageshow', refresh);
    };
  }, []);

  const setKey = useCallback((key: string, remember = false) => {
    apiKey.set(key, remember);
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

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function HostedSession({
  children,
  runAction,
  internalEnabled,
}: {
  children: ReactNode;
  internalEnabled: boolean;
  runAction?: RunAction;
}) {
  const value: SessionContextValue = {
    session: {
      roles: ['reader', 'author'],
      scope: {},
      mcpEnabled: false,
      internalEnabled,
      authenticated: true,
      readOnlyProxy: false,
    },
    loading: false,
    hosted: true,
    runAction,
    canWrite: true,
    canRead: true,
    hasKey: false,
    version: 0,
    setKey: () => {},
    reload: () => {},
  };
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession() {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used within SessionProvider');
  return context;
}
