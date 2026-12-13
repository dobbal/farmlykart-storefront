import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import type { Session, User as SupabaseUser } from '@supabase/supabase-js';
import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  type User as FirebaseUser,
} from 'firebase/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import {
  getActiveSupabaseCredentials,
  supabase,
  waitForSupabaseSync,
} from '@/lib/supabase';

export type CustomerAuthProviderType = 'google' | 'supabase';

export interface CustomerProfile {
  id: string;
  email: string;
  fullName: string;
  avatarUrl: string;
  provider: CustomerAuthProviderType;
}

export interface CustomerAuthCredentials {
  token: string;
  provider: 'firebase' | 'supabase';
}

interface SignUpResult {
  error: string | null;
  needsEmailConfirmation: boolean;
}

interface AuthActionResult {
  error: string | null;
}

interface CustomerAuthContextValue {
  user: CustomerProfile | null;
  session: Session | null;
  authProvider: CustomerAuthProviderType | null;
  loading: boolean;
  isConfigured: boolean;
  isGoogleAuthAvailable: boolean;
  signInWithGoogle: () => Promise<AuthActionResult>;
  signInWithPassword: (email: string, password: string) => Promise<AuthActionResult>;
  signUp: (email: string, password: string, fullName?: string) => Promise<SignUpResult>;
  signInWithOtp: (email: string) => Promise<AuthActionResult>;
  verifyEmailOtp: (email: string, token: string) => Promise<AuthActionResult>;
  signOut: () => Promise<void>;
  getAccessToken: () => Promise<string | null>;
  getAuthCredentials: () => Promise<CustomerAuthCredentials | null>;
}

const isFirebaseConfigured = Boolean(
  firebaseConfig &&
    typeof firebaseConfig.apiKey === 'string' &&
    firebaseConfig.apiKey.trim() &&
    typeof firebaseConfig.projectId === 'string' &&
    firebaseConfig.projectId.trim()
);

function getFirebaseAuthInstance() {
  if (!isFirebaseConfigured) return null;
  const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
  return getAuth(app);
}

// Dedicated minimal-privilege Google provider for storefront customer sign-in (email + profile only)
function createCustomerGoogleProvider(): GoogleAuthProvider {
  const provider = new GoogleAuthProvider();
  provider.addScope('email');
  provider.addScope('profile');
  provider.setCustomParameters({ prompt: 'select_account' });
  return provider;
}

function mapSupabaseUser(sbUser: SupabaseUser): CustomerProfile {
  return {
    id: sbUser.id,
    email: String(sbUser.email || '').trim().toLowerCase(),
    fullName:
      typeof sbUser.user_metadata?.full_name === 'string'
        ? sbUser.user_metadata.full_name.trim()
        : '',
    avatarUrl:
      typeof sbUser.user_metadata?.avatar_url === 'string'
        ? sbUser.user_metadata.avatar_url.trim()
        : '',
    provider: 'supabase',
  };
}

function mapFirebaseUser(fbUser: FirebaseUser): CustomerProfile {
  return {
    id: fbUser.uid,
    email: String(fbUser.email || '').trim().toLowerCase(),
    fullName: String(fbUser.displayName || '').trim(),
    avatarUrl: String(fbUser.photoURL || '').trim(),
    provider: 'google',
  };
}

const CustomerAuthContext = createContext<CustomerAuthContextValue | undefined>(undefined);

export function CustomerAuthProvider({ children }: { children: ReactNode }) {
  const [supabaseSession, setSupabaseSession] = useState<Session | null>(null);
  const [supabaseUser, setSupabaseUser] = useState<SupabaseUser | null>(null);
  const [firebaseUser, setFirebaseUser] = useState<FirebaseUser | null>(null);
  const [supabaseReady, setSupabaseReady] = useState(false);
  const [firebaseReady, setFirebaseReady] = useState(!isFirebaseConfigured);
  const [isConfigured, setIsConfigured] = useState(() => getActiveSupabaseCredentials().isConfigured);

  // 1. Bind Supabase Auth listener
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const bindSupabaseAuth = async () => {
      try {
        await waitForSupabaseSync();
        if (!active) return;

        const creds = getActiveSupabaseCredentials();
        setIsConfigured(creds.isConfigured);

        if (!creds.isConfigured) {
          setSupabaseSession(null);
          setSupabaseUser(null);
          setSupabaseReady(true);
          return;
        }

        const { data } = await supabase.auth.getSession();
        if (!active) return;
        setSupabaseSession(data?.session ?? null);
        setSupabaseUser(data?.session?.user ?? null);
        setSupabaseReady(true);

        if (unsubscribe) {
          unsubscribe();
          unsubscribe = null;
        }

        const { data: listener } = supabase.auth.onAuthStateChange((_event, nextSession) => {
          if (!active) return;
          setSupabaseSession(nextSession ?? null);
          setSupabaseUser(nextSession?.user ?? null);
          setSupabaseReady(true);
        });
        unsubscribe = () => listener.subscription.unsubscribe();
      } catch {
        if (!active) return;
        setSupabaseReady(true);
      }
    };

    bindSupabaseAuth();

    const handleReconnect = () => {
      bindSupabaseAuth();
    };
    window.addEventListener('farmlykart_supabase_connected', handleReconnect);

    return () => {
      active = false;
      window.removeEventListener('farmlykart_supabase_connected', handleReconnect);
      if (unsubscribe) unsubscribe();
    };
  }, []);

  // 2. Bind Firebase Google Auth listener
  useEffect(() => {
    const fbAuth = getFirebaseAuthInstance();
    if (!fbAuth) {
      setFirebaseReady(true);
      return;
    }

    const unsubscribe = onAuthStateChanged(fbAuth, (nextUser) => {
      setFirebaseUser(nextUser ?? null);
      setFirebaseReady(true);
    });

    return () => unsubscribe();
  }, []);

  const user = useMemo<CustomerProfile | null>(() => {
    if (firebaseUser?.email) {
      return mapFirebaseUser(firebaseUser);
    }
    if (supabaseUser) {
      return mapSupabaseUser(supabaseUser);
    }
    return null;
  }, [firebaseUser, supabaseUser]);

  const authProvider: CustomerAuthProviderType | null = user?.provider ?? null;
  const loading = !(supabaseReady && firebaseReady);

  const signInWithGoogle = useCallback(async (): Promise<AuthActionResult> => {
    const fbAuth = getFirebaseAuthInstance();
    if (!fbAuth) {
      return { error: 'Google sign-in is not configured in this environment.' };
    }

    try {
      const provider = createCustomerGoogleProvider();
      const result = await signInWithPopup(fbAuth, provider);
      if (!result.user?.email) {
        return { error: 'Google sign-in did not return an email address.' };
      }
      setFirebaseUser(result.user);
      return { error: null };
    } catch (err: any) {
      const code = String(err?.code || '');
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        return { error: 'Google sign-in popup was closed. Please try again.' };
      }
      if (code === 'auth/popup-blocked') {
        return { error: 'Your browser blocked the Google sign-in popup. Please allow popups and try again.' };
      }
      return { error: err?.message || 'Google sign-in failed. Please try again.' };
    }
  }, []);

  const signInWithPassword = useCallback(
    async (email: string, password: string): Promise<AuthActionResult> => {
      await waitForSupabaseSync();
      const creds = getActiveSupabaseCredentials();
      if (!creds.isConfigured) {
        return { error: 'Email sign-in is not configured yet.' };
      }

      const cleanEmail = email.trim().toLowerCase();
      const { data, error } = await supabase.auth.signInWithPassword({
        email: cleanEmail,
        password,
      });

      if (error) {
        return { error: error.message || 'Sign in failed. Please check your email and password.' };
      }

      setSupabaseSession(data.session ?? null);
      setSupabaseUser(data.user ?? data.session?.user ?? null);
      return { error: null };
    },
    []
  );

  const signUp = useCallback(
    async (email: string, password: string, fullName?: string): Promise<SignUpResult> => {
      await waitForSupabaseSync();
      const creds = getActiveSupabaseCredentials();
      if (!creds.isConfigured) {
        return {
          error: 'Account sign-up is not configured yet.',
          needsEmailConfirmation: false,
        };
      }

      const cleanEmail = email.trim().toLowerCase();
      const cleanName = (fullName || '').trim();
      const currentPath =
        typeof window !== 'undefined' && window.location.pathname
          ? window.location.pathname
          : '/checkout';
      const emailRedirectTo =
        typeof window !== 'undefined' ? `${window.location.origin}${currentPath}` : undefined;

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          ...(emailRedirectTo ? { emailRedirectTo } : {}),
          ...(cleanName ? { data: { full_name: cleanName } } : {}),
        },
      });

      if (error) {
        return {
          error: error.message || 'Could not create your account. Please try again.',
          needsEmailConfirmation: false,
        };
      }

      if (data.session) {
        setSupabaseSession(data.session);
        setSupabaseUser(data.user ?? data.session.user ?? null);
        return { error: null, needsEmailConfirmation: false };
      }

      return { error: null, needsEmailConfirmation: true };
    },
    []
  );

  const signInWithOtp = useCallback(async (email: string): Promise<AuthActionResult> => {
    await waitForSupabaseSync();
    const creds = getActiveSupabaseCredentials();
    if (!creds.isConfigured) {
      return { error: 'Email code sign-in is not configured yet.' };
    }

    const cleanEmail = email.trim().toLowerCase();
    const currentPath =
      typeof window !== 'undefined' && window.location.pathname
        ? window.location.pathname
        : '/checkout';
    const emailRedirectTo =
      typeof window !== 'undefined' ? `${window.location.origin}${currentPath}` : undefined;

    const { error } = await supabase.auth.signInWithOtp({
      email: cleanEmail,
      options: {
        shouldCreateUser: true,
        ...(emailRedirectTo ? { emailRedirectTo } : {}),
      },
    });

    if (error) {
      return { error: error.message || 'Could not send verification email.' };
    }
    return { error: null };
  }, []);

  const verifyEmailOtp = useCallback(
    async (email: string, token: string): Promise<AuthActionResult> => {
      await waitForSupabaseSync();
      const cleanEmail = email.trim().toLowerCase();
      const cleanToken = token.trim();

      const { data, error } = await supabase.auth.verifyOtp({
        email: cleanEmail,
        token: cleanToken,
        type: 'email',
      });

      if (error) {
        return { error: error.message || 'Invalid or expired verification code.' };
      }

      setSupabaseSession(data.session ?? null);
      setSupabaseUser(data.user ?? data.session?.user ?? null);
      return { error: null };
    },
    []
  );

  const signOut = useCallback(async () => {
    await waitForSupabaseSync();
    const fbAuth = getFirebaseAuthInstance();
    await Promise.allSettled([
      supabase.auth.signOut(),
      fbAuth ? fbAuth.signOut() : Promise.resolve(),
    ]);
    setSupabaseSession(null);
    setSupabaseUser(null);
    setFirebaseUser(null);
  }, []);

  const getAuthCredentials = useCallback(async (): Promise<CustomerAuthCredentials | null> => {
    const fbAuth = getFirebaseAuthInstance();
    const currentFbUser = fbAuth?.currentUser || firebaseUser;
    if (currentFbUser?.email) {
      try {
        const idToken = await currentFbUser.getIdToken();
        if (idToken) {
          return { token: idToken, provider: 'firebase' };
        }
      } catch {
        // Fall through to Supabase check
      }
    }

    await waitForSupabaseSync();
    const { data } = await supabase.auth.getSession();
    const current = data?.session ?? null;
    if (!current?.access_token) return null;

    const expiresAtMs = (current.expires_at ?? 0) * 1000;
    if (expiresAtMs > 0 && expiresAtMs - Date.now() < 60_000) {
      const { data: refreshed } = await supabase.auth.refreshSession();
      if (refreshed?.session?.access_token) {
        setSupabaseSession(refreshed.session);
        setSupabaseUser(refreshed.session.user ?? null);
        return { token: refreshed.session.access_token, provider: 'supabase' };
      }
    }

    return { token: current.access_token, provider: 'supabase' };
  }, [firebaseUser]);

  const getAccessToken = useCallback(async (): Promise<string | null> => {
    const creds = await getAuthCredentials();
    return creds?.token ?? null;
  }, [getAuthCredentials]);

  const value = useMemo<CustomerAuthContextValue>(
    () => ({
      user,
      session: supabaseSession,
      authProvider,
      loading,
      isConfigured: isConfigured || isFirebaseConfigured,
      isGoogleAuthAvailable: isFirebaseConfigured,
      signInWithGoogle,
      signInWithPassword,
      signUp,
      signInWithOtp,
      verifyEmailOtp,
      signOut,
      getAccessToken,
      getAuthCredentials,
    }),
    [
      user,
      supabaseSession,
      authProvider,
      loading,
      isConfigured,
      signInWithGoogle,
      signInWithPassword,
      signUp,
      signInWithOtp,
      verifyEmailOtp,
      signOut,
      getAccessToken,
      getAuthCredentials,
    ]
  );

  return <CustomerAuthContext.Provider value={value}>{children}</CustomerAuthContext.Provider>;
}

export function useCustomerAuth(): CustomerAuthContextValue {
  const ctx = useContext(CustomerAuthContext);
  if (!ctx) {
    throw new Error('useCustomerAuth must be used within a CustomerAuthProvider');
  }
  return ctx;
}
