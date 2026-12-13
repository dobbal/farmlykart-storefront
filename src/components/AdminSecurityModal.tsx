import { useState, useEffect } from 'react';
import {
  X, ShieldCheck, Mail, Lock, CheckCircle2, AlertCircle,
  Loader2, ArrowRight, Eye, EyeOff, Send
} from 'lucide-react';
import {
  getLinkedAdminEmail,
  setLinkedAdminEmail,
  updateAuthenticatedAdminPassword,
  sendRecoveryEmailTest,
} from '@/lib/adminRecovery';
import { useToast } from '@/context/ToastContext';

interface AdminSecurityModalProps {
  open: boolean;
  onClose: () => void;
  role: 'admin' | 'store_manager';
  storeId?: string;
  storeName?: string;
}

export function AdminSecurityModal({
  open,
  onClose,
  role,
  storeName,
}: AdminSecurityModalProps) {
  const { showToast } = useToast();

  const [activeTab, setActiveTab] = useState<'email' | 'password' | 'test'>('email');
  const [currentEmail, setCurrentEmail] = useState('');
  const [newEmail, setNewEmail] = useState('');
  const [savingEmail, setSavingEmail] = useState(false);

  // Direct Password update states
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPass, setShowPass] = useState(false);
  const [updatingPass, setUpdatingPass] = useState(false);

  // Test email dispatch states
  const [testSent, setTestSent] = useState(false);
  const [testMessage, setTestMessage] = useState('');
  const [testingOtp, setTestingOtp] = useState(false);

  useEffect(() => {
    if (open) {
      getLinkedAdminEmail().then((email) => {
        const val = email || '';
        setCurrentEmail(val);
        setNewEmail(val);
      });
      setNewPassword('');
      setConfirmPassword('');
      setTestSent(false);
      setTestMessage('');
    }
  }, [open]);

  if (!open) return null;

  const handleSaveEmail = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const clean = newEmail.trim().toLowerCase();
    if (!clean || !clean.includes('@') || !clean.includes('.')) {
      showToast('Please enter a valid email address.', 'error');
      return;
    }

    setSavingEmail(true);
    try {
      const res = await setLinkedAdminEmail(clean);
      if (res.success) {
        setCurrentEmail(clean);
        showToast(`Recovery email successfully updated to ${clean}`);
      } else {
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to update linked email', 'error');
    } finally {
      setSavingEmail(false);
    }
  };

  const handleTestOtpDispatch = async () => {
    setTestingOtp(true);
    setTestSent(false);
    setTestMessage('');
    try {
      const res = await sendRecoveryEmailTest({
        role,
        email: currentEmail || newEmail,
        storeName,
      });

      if (res.success) {
        setTestSent(true);
        setTestMessage(res.message);
        showToast(res.message);
      } else {
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Failed to send test email', 'error');
    } finally {
      setTestingOtp(false);
    }
  };

  const handleDirectPasswordChange = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (newPassword.trim().length < 6) {
      showToast('New password must be at least 6 characters long', 'error');
      return;
    }
    if (newPassword.trim() !== confirmPassword.trim()) {
      showToast('Passwords do not match', 'error');
      return;
    }

    setUpdatingPass(true);
    try {
      const res = await updateAuthenticatedAdminPassword({
        newPassword: newPassword.trim(),
        email: currentEmail || newEmail || undefined,
      });

      if (res.success) {
        showToast(res.message || 'Password updated securely!');
        setNewPassword('');
        setConfirmPassword('');
        onClose();
      } else {
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      showToast(err?.message || 'Password update failed', 'error');
    } finally {
      setUpdatingPass(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-fade-in">
      <div className="card max-w-lg w-full p-6 sm:p-7 shadow-2xl border border-gray-100 bg-white relative max-h-[90vh] overflow-y-auto">
        {/* Close Button */}
        <button
          type="button"
          onClick={onClose}
          className="absolute right-4 top-4 text-gray-400 hover:text-gray-600 p-1.5 rounded-xl hover:bg-gray-100 transition"
          aria-label="Close"
        >
          <X className="h-5 w-5" />
        </button>

        {/* Header */}
        <div className="flex items-center gap-3 mb-5">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-800 shrink-0">
            <ShieldCheck className="h-6 w-6" />
          </div>
          <div>
            <h3 className="text-lg font-black text-gray-900 tracking-tight">
              Admin Security & Recovery Email
            </h3>
            <p className="text-xs text-gray-500">
              Manage linked recovery email, test OTP dispatch, and master credentials
            </p>
          </div>
        </div>

        {/* Tab navigation */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-gray-100 mb-5 text-xs font-bold">
          <button
            type="button"
            onClick={() => setActiveTab('email')}
            className={`py-2 px-2.5 rounded-lg transition-all text-center ${
              activeTab === 'email'
                ? 'bg-white text-emerald-900 shadow-xs'
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Linked Email
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('password')}
            className={`py-2 px-2.5 rounded-lg transition-all text-center ${
              activeTab === 'password'
                ? 'bg-white text-emerald-900 shadow-xs'
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Change Password
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('test')}
            className={`py-2 px-2.5 rounded-lg transition-all text-center ${
              activeTab === 'test'
                ? 'bg-white text-emerald-900 shadow-xs'
                : 'text-gray-500 hover:text-gray-800'
            }`}
          >
            Test OTP Email
          </button>
        </div>

        {/* TAB 1: LINKED EMAIL */}
        {activeTab === 'email' && (
          <form onSubmit={handleSaveEmail} className="space-y-4">
            <div className="p-3.5 bg-emerald-50 rounded-2xl border border-emerald-100/90 text-xs space-y-1.5">
              <span className="font-bold text-emerald-900 flex items-center gap-1.5">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" /> Currently Active Recovery Address:
              </span>
              <p className="font-mono text-sm font-extrabold text-emerald-950 bg-white/80 px-2.5 py-1 rounded-lg border border-emerald-200 truncate">
                {currentEmail || 'None linked yet'}
              </p>
              <p className="text-[11px] text-emerald-700 leading-tight">
                All password recovery OTP codes for the Platform Admin are automatically dispatched to this address.
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block mb-1">
                Link New Recovery Email Address
              </label>
              <div className="relative">
                <Mail className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type="email"
                  required
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  placeholder="e.g. info@noahexim.com"
                  className="input-field pl-10 py-2.5 text-sm"
                />
              </div>
            </div>

            {/* Quick pre-fill button */}
            <div className="flex items-center justify-between text-xs pt-0.5">
              <span className="text-gray-500">Quick set:</span>
              <button
                type="button"
                onClick={() => setNewEmail('info@noahexim.com')}
                className="text-emerald-700 hover:text-emerald-800 font-semibold underline text-[11px] cursor-pointer"
              >
                Set to info@noahexim.com
              </button>
            </div>

            <div className="pt-2 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary flex-1 py-2.5 text-xs font-semibold"
              >
                Done
              </button>
              <button
                type="submit"
                disabled={savingEmail || newEmail === currentEmail}
                className="btn-primary flex-1 py-2.5 text-xs font-bold shadow-xs hover:shadow-md transition"
              >
                {savingEmail ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Saving...
                  </>
                ) : (
                  <>
                    Save Linked Email <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* TAB 2: CHANGE PASSWORD */}
        {activeTab === 'password' && (
          <form onSubmit={handleDirectPasswordChange} className="space-y-3.5">
            <div className="p-3 bg-amber-50 rounded-2xl border border-amber-200/80 text-xs text-amber-900 space-y-1">
              <p className="font-bold flex items-center gap-1.5">
                <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                Update Master Admin Password
              </p>
              <p className="text-[11px] text-amber-800">
                You are authenticated as {role === 'admin' ? 'Master Admin' : storeName}. Changing your password will update the credential across all devices.
              </p>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block mb-1">
                New Password (minimum 6 characters)
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="Enter secure new password"
                  className="input-field pl-10 pr-10 py-2.5 text-sm"
                />
                <button
                  type="button"
                  onClick={() => setShowPass(!showPass)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600 p-1"
                >
                  {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            <div>
              <label className="text-xs font-bold text-gray-700 uppercase tracking-wider block mb-1">
                Confirm New Password
              </label>
              <div className="relative">
                <Lock className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                <input
                  type={showPass ? 'text' : 'password'}
                  required
                  minLength={6}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-type new password"
                  className="input-field pl-10 py-2.5 text-sm"
                />
              </div>
            </div>

            <div className="pt-2 flex gap-2">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary flex-1 py-2.5 text-xs font-semibold"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={updatingPass || !newPassword}
                className="btn-primary flex-1 py-2.5 text-xs font-bold shadow-xs hover:shadow-md transition"
              >
                {updatingPass ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Updating...
                  </>
                ) : (
                  <>
                    Update Master Password <ArrowRight className="h-3.5 w-3.5" />
                  </>
                )}
              </button>
            </div>
          </form>
        )}

        {/* TAB 3: TEST RECOVERY EMAIL DISPATCH */}
        {activeTab === 'test' && (
          <div className="space-y-4">
            <div className="p-3 bg-gray-50 rounded-2xl border border-gray-200 text-xs text-gray-600 space-y-1.5">
              <span className="font-bold text-gray-900 flex items-center gap-1.5">
                <Send className="h-4 w-4 text-emerald-600" /> Test Delivery to Linked Email
              </span>
              <p className="text-[11px] text-gray-500 leading-relaxed">
                Click below to dispatch a test verification email to{' '}
                <strong className="text-gray-800">{currentEmail || 'your linked email'}</strong> via your configured server email provider.
              </p>
            </div>

            {testSent && testMessage && (
              <div className="p-3 bg-emerald-50 rounded-xl border border-emerald-200 text-xs text-emerald-800 font-medium flex items-start gap-2 animate-fade-in">
                <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0 mt-0.5" />
                <span>{testMessage}</span>
              </div>
            )}

            <button
              type="button"
              onClick={handleTestOtpDispatch}
              disabled={testingOtp || !(currentEmail || newEmail)}
              className="btn-primary w-full py-3 text-xs font-bold shadow-xs flex items-center justify-center gap-2 disabled:opacity-60"
            >
              {testingOtp ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Dispatching Test Email...
                </>
              ) : (
                <>
                  <Send className="h-4 w-4" /> Send Test Email to {currentEmail || newEmail || 'Linked Email'}
                </>
              )}
            </button>

            <div className="pt-2 border-t border-gray-100 flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="btn-secondary py-2 px-4 text-xs font-semibold"
              >
                Close
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
