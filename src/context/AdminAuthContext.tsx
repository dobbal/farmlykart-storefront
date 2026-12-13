import {
  createContext,
  useContext,
  useEffect,
  useState,
  useCallback,
  useMemo,
  type ReactNode,
} from 'react';
import {
  clearAdminSessionToken,
  getAdminSessionToken,
  setAdminSessionToken,
} from '@/lib/adminSession';

type AdminRole = 'admin' | 'store_manager' | null;

interface AdminAuthContextValue {
  role: AdminRole;
  storeId: string | null;
  storeName: string;
  login: (
    role: AdminRole,
    storeId?: string | null,
    storeName?: string,
    token?: string | null
  ) => void;
  logout: () => void;
  getToken: () => string | null;
  isAuthenticated: boolean;
}

const AdminAuthContext = createContext<AdminAuthContextValue | undefined>(undefined);

const LEGACY_STORAGE_KEY = 'farmlykart_admin_auth';

export function AdminAuthProvider({ children }: { children: ReactNode }) {
  const [role, setRole] = useState<AdminRole>(null);
  const [storeId, setStoreId] = useState<string | null>(null);
  const [storeName, setStoreName] = useState('');

  // Purge any legacy forgeable localStorage admin session flag on mount
  useEffect(() => {
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
  }, []);

  const login = useCallback(
    (
      r: AdminRole,
      sid: string | null = null,
      sname = '',
      token: string | null = null
    ) => {
      setRole(r);
      setStoreId(sid);
      setStoreName(sname);
      setAdminSessionToken(token);
      try {
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      } catch {
        // ignore
      }
    },
    []
  );

  const logout = useCallback(() => {
    setRole(null);
    setStoreId(null);
    setStoreName('');
    clearAdminSessionToken();
    try {
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const getToken = useCallback(() => getAdminSessionToken(), []);

  const contextValue = useMemo(
    () => ({
      role,
      storeId,
      storeName,
      login,
      logout,
      getToken,
      isAuthenticated: role !== null && Boolean(getAdminSessionToken()),
    }),
    [role, storeId, storeName, login, logout, getToken]
  );

  return (
    <AdminAuthContext.Provider value={contextValue}>
      {children}
    </AdminAuthContext.Provider>
  );
}

export function useAdminAuth() {
  const ctx = useContext(AdminAuthContext);
  if (!ctx) throw new Error('useAdminAuth must be used within AdminAuthProvider');
  return ctx;
}
