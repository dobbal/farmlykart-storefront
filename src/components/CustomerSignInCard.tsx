import { useState, type FormEvent, type ReactNode } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  KeyRound,
  Loader2,
  Lock,
  Mail,
  UserCheck,
} from 'lucide-react';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { useToast } from '@/context/ToastContext';
import { GoogleSignInButton } from '@/components/GoogleSignInButton';

type AuthMode = 'signin' | 'signup' | 'otp';

interface CustomerSignInCardProps {
  title: string;
  subtitle: string;
  successToastMessage?: string;
  footer?: ReactNode;
}

export function CustomerSignInCard({
  title,
  subtitle,
  successToastMessage = 'Signed in successfully!',
  footer,
}: CustomerSignInCardProps) {
  const { showToast } = useToast();
  const {
    isGoogleAuthAvailable,
    signInWithGoogle,
    signInWithPassword,
    signUp,
    signInWithOtp,
    verifyEmailOtp,
  } = useCustomerAuth();

  const [authMode, setAuthMode] = useState<AuthMode>('signin');
  const [authEmail, setAuthEmail] = useState('');
  const [authPassword, setAuthPassword] = useState('');
  const [authFullName, setAuthFullName] = useState('');
  const [authOtpCode, setAuthOtpCode] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [authSubmitting, setAuthSubmitting] = useState(false);
  const [googleSigningIn, setGoogleSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authNotice, setAuthNotice] = useState<string | null>(null);

  const handleGoogleCustomerSignIn = async () => {
    setAuthError(null);
    setAuthNotice(null);
    setGoogleSigningIn(true);
    try {
      const { error } = await signInWithGoogle();
      if (error) {
        setAuthError(error);
        return;
      }
      showToast(successToastMessage);
    } finally {
      setGoogleSigningIn(false);
    }
  };

  const handleAuthSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setAuthError(null);
    setAuthNotice(null);

    const cleanEmail = authEmail.trim().toLowerCase();
    if (!cleanEmail) {
      setAuthError('Please enter your email address.');
      return;
    }

    setAuthSubmitting(true);
    try {
      if (authMode === 'signin') {
        if (!authPassword) {
          setAuthError('Please enter your password.');
          return;
        }
        const { error } = await signInWithPassword(cleanEmail, authPassword);
        if (error) {
          setAuthError(error);
          return;
        }
        showToast(successToastMessage);
      } else if (authMode === 'signup') {
        if (authPassword.length < 6) {
          setAuthError('Password must be at least 6 characters.');
          return;
        }
        const { error, needsEmailConfirmation } = await signUp(
          cleanEmail,
          authPassword,
          authFullName
        );
        if (error) {
          setAuthError(error);
          return;
        }
        if (needsEmailConfirmation) {
          setAuthNotice(
            `Account created! Check ${cleanEmail} for your confirmation link, then return here to sign in.`
          );
          setAuthMode('signin');
          setAuthPassword('');
        } else {
          showToast(successToastMessage);
        }
      } else if (authMode === 'otp') {
        if (!otpSent) {
          const { error } = await signInWithOtp(cleanEmail);
          if (error) {
            setAuthError(error);
            return;
          }
          setOtpSent(true);
          setAuthNotice(`We sent a 6-digit verification code to ${cleanEmail}.`);
        } else {
          if (authOtpCode.trim().length < 6) {
            setAuthError('Please enter the 6-digit code sent to your email.');
            return;
          }
          const { error } = await verifyEmailOtp(cleanEmail, authOtpCode);
          if (error) {
            setAuthError(error);
            return;
          }
          showToast(successToastMessage);
        }
      }
    } finally {
      setAuthSubmitting(false);
    }
  };

  return (
    <div className="card p-5 space-y-4 border-emerald-200 animate-fade-in">
      <div className="flex items-start gap-3">
        <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-700">
          <KeyRound className="h-5 w-5" />
        </div>
        <div>
          <h2 className="font-extrabold text-gray-900 text-base">{title}</h2>
          <p className="text-xs text-gray-500 mt-0.5 leading-relaxed">{subtitle}</p>
        </div>
      </div>

      {/* Primary Google / Gmail Sign-In */}
      {isGoogleAuthAvailable && (
        <div className="space-y-3">
          <GoogleSignInButton
            onClick={handleGoogleCustomerSignIn}
            loading={googleSigningIn}
            label="Continue with Google / Gmail"
            className="w-full py-3"
          />
          <div className="relative flex items-center py-0.5">
            <div className="flex-grow border-t border-gray-200" />
            <span className="mx-3 shrink-0 text-[11px] font-semibold uppercase tracking-wider text-gray-400">
              or continue with email
            </span>
            <div className="flex-grow border-t border-gray-200" />
          </div>
        </div>
      )}

      {/* Mode Tabs */}
      <div className="grid grid-cols-3 gap-1.5 rounded-xl bg-gray-100 p-1">
        {(
          [
            { id: 'signin', label: 'Sign In' },
            { id: 'signup', label: 'Create Account' },
            { id: 'otp', label: 'Email Code' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              setAuthMode(tab.id);
              setAuthError(null);
              setAuthNotice(null);
              setOtpSent(false);
            }}
            className={`rounded-lg py-2 text-xs font-bold transition-all ${
              authMode === tab.id
                ? 'bg-white text-emerald-700 shadow-2xs'
                : 'text-gray-500 hover:text-gray-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <form onSubmit={handleAuthSubmit} className="space-y-3">
        {authMode === 'signup' && (
          <div>
            <label className="text-xs font-bold text-gray-700">Full Name</label>
            <input
              type="text"
              value={authFullName}
              onChange={(e) => setAuthFullName(e.target.value)}
              className="input-field mt-1"
              placeholder="Your full name"
              autoComplete="name"
            />
          </div>
        )}

        <div>
          <label className="text-xs font-bold text-gray-700">Email Address *</label>
          <input
            type="email"
            required
            value={authEmail}
            onChange={(e) => setAuthEmail(e.target.value)}
            className="input-field mt-1"
            placeholder="you@example.com"
            autoComplete="email"
          />
        </div>

        {authMode !== 'otp' && (
          <div>
            <label className="text-xs font-bold text-gray-700">Password *</label>
            <input
              type="password"
              required
              minLength={6}
              value={authPassword}
              onChange={(e) => setAuthPassword(e.target.value)}
              className="input-field mt-1"
              placeholder={
                authMode === 'signup'
                  ? 'Create a password (min 6 chars)'
                  : 'Enter your password'
              }
              autoComplete={authMode === 'signup' ? 'new-password' : 'current-password'}
            />
          </div>
        )}

        {authMode === 'otp' && otpSent && (
          <div>
            <label className="text-xs font-bold text-gray-700">Verification Code *</label>
            <input
              type="text"
              inputMode="numeric"
              required
              value={authOtpCode}
              onChange={(e) => setAuthOtpCode(e.target.value.replace(/\s+/g, ''))}
              className="input-field mt-1 font-mono tracking-widest"
              placeholder="Enter 6-digit code"
            />
          </div>
        )}

        {authError && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-700 flex items-start gap-2">
            <AlertCircle className="h-4 w-4 shrink-0 text-rose-600 mt-0.5" />
            <span className="leading-relaxed">{authError}</span>
          </div>
        )}

        {authNotice && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 flex items-start gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
            <span className="leading-relaxed">{authNotice}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={authSubmitting}
          className="btn-primary w-full py-3 text-sm font-bold flex items-center justify-center gap-2 disabled:opacity-60"
        >
          {authSubmitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" /> Please wait...
            </>
          ) : authMode === 'signin' ? (
            <>
              <Lock className="h-4 w-4" /> Sign In &amp; Continue
            </>
          ) : authMode === 'signup' ? (
            <>
              <UserCheck className="h-4 w-4" /> Create Account &amp; Continue
            </>
          ) : otpSent ? (
            <>
              <CheckCircle2 className="h-4 w-4" /> Verify Code &amp; Sign In
            </>
          ) : (
            <>
              <Mail className="h-4 w-4" /> Send Verification Code
            </>
          )}
        </button>
      </form>

      {footer}
    </div>
  );
}
