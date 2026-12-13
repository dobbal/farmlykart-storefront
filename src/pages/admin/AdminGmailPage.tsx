import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  Mail,
  RefreshCw,
  Search,
  Send,
  Inbox,
  FileText,
  ShoppingBag,
  Trash2,
  Archive,
  MailOpen,
  Reply,
  X,
  LogOut,
  Loader2,
  AlertTriangle,
  CheckCircle2,
  ArrowLeft,
  Save,
  ShieldCheck,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  initGmailAuth,
  signInWithGoogleForGmail,
  getGmailAccessToken,
  logoutGmail,
} from '@/lib/gmailAuth';
import {
  fetchGmailProfile,
  listGmailMessages,
  getGmailMessageDetail,
  sendGmailMessage,
  createGmailDraft,
  trashGmailMessage,
  modifyGmailMessageLabels,
  type GmailProfile,
  type GmailMessageSummary,
  type GmailMessageDetail,
} from '@/lib/gmailApi';
import { GoogleSignInButton } from '@/components/GoogleSignInButton';
import { useToast } from '@/context/ToastContext';

type GmailFolder = 'INBOX' | 'SENT' | 'DRAFT' | 'ORDERS';

interface PendingConfirmation {
  title: string;
  description: string;
  details?: { label: string; value: string }[];
  confirmLabel: string;
  variant: 'primary' | 'danger';
  onConfirm: () => Promise<void>;
}

const FOLDER_TABS: { id: GmailFolder; label: string; icon: typeof Inbox }[] = [
  { id: 'INBOX', label: 'Inbox', icon: Inbox },
  { id: 'ORDERS', label: 'Order Emails', icon: ShoppingBag },
  { id: 'SENT', label: 'Sent', icon: Send },
  { id: 'DRAFT', label: 'Drafts', icon: FileText },
];

function extractEmailAddress(fromHeader: string): string {
  const angleMatch = fromHeader.match(/<([^>]+)>/);
  if (angleMatch?.[1]) return angleMatch[1].trim();
  return fromHeader.trim();
}

function formatShortDate(rawDate: string): string {
  if (!rawDate) return '';
  const parsed = new Date(rawDate);
  if (Number.isNaN(parsed.getTime())) return rawDate.slice(0, 16);
  const now = new Date();
  const isSameDay =
    parsed.getFullYear() === now.getFullYear() &&
    parsed.getMonth() === now.getMonth() &&
    parsed.getDate() === now.getDate();
  if (isSameDay) {
    return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }
  return parsed.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export function AdminGmailPage() {
  const { showToast } = useToast();

  // Auth state
  const [authReady, setAuthReady] = useState(false);
  const [needsAuth, setNeedsAuth] = useState(true);
  const [isLoggingIn, setIsLoggingIn] = useState(false);
  const [gmailUser, setGmailUser] = useState<User | null>(null);
  const [accessToken, setAccessToken] = useState<string | null>(null);
  const [profile, setProfile] = useState<GmailProfile | null>(null);

  // Mailbox state
  const [activeFolder, setActiveFolder] = useState<GmailFolder>('INBOX');
  const [searchInput, setSearchInput] = useState('');
  const [appliedSearch, setAppliedSearch] = useState('');
  const [messages, setMessages] = useState<GmailMessageSummary[]>([]);
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [selectedMessageId, setSelectedMessageId] = useState<string | null>(null);
  const [selectedDetail, setSelectedDetail] = useState<GmailMessageDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Compose state
  const [composeOpen, setComposeOpen] = useState(false);
  const [composeTo, setComposeTo] = useState('');
  const [composeSubject, setComposeSubject] = useState('');
  const [composeBody, setComposeBody] = useState('');

  // Mandatory explicit confirmation state for all mutating/destructive Gmail actions
  const [pendingConfirm, setPendingConfirm] = useState<PendingConfirmation | null>(null);
  const [executingConfirm, setExecutingConfirm] = useState(false);

  const handleApiError = useCallback(
    (err: unknown, fallbackMsg: string) => {
      const apiErr = err as Error & { status?: number };
      if (apiErr?.status === 401 || apiErr?.status === 403) {
        setNeedsAuth(true);
        setAccessToken(null);
        setErrorBanner('Your Google Gmail session expired. Please sign in again to continue.');
        showToast('Gmail session expired — please reconnect', 'error');
        return;
      }
      const message = apiErr?.message || fallbackMsg;
      setErrorBanner(message);
      showToast(message, 'error');
    },
    [showToast]
  );

  const loadMailbox = useCallback(
    async (token: string, folder: GmailFolder, query: string) => {
      setLoadingMessages(true);
      setErrorBanner(null);
      try {
        const labelIds =
          folder === 'INBOX'
            ? ['INBOX']
            : folder === 'SENT'
            ? ['SENT']
            : folder === 'DRAFT'
            ? ['DRAFT']
            : undefined;

        const baseQuery = folder === 'ORDERS' ? '(FarmlyKart OR Order OR UTR OR Delivery)' : '';
        const combinedQuery = [baseQuery, query.trim()].filter(Boolean).join(' ');

        const list = await listGmailMessages(token, {
          labelIds,
          query: combinedQuery || undefined,
          maxResults: 25,
        });
        setMessages(list);
      } catch (err) {
        handleApiError(err, 'Failed to load Gmail messages');
      } finally {
        setLoadingMessages(false);
      }
    },
    [handleApiError]
  );

  const loadProfileAndInbox = useCallback(
    async (token: string, folder: GmailFolder, query: string) => {
      try {
        const prof = await fetchGmailProfile(token);
        setProfile(prof);
      } catch (err) {
        handleApiError(err, 'Failed to load Gmail profile');
        return;
      }
      await loadMailbox(token, folder, query);
    },
    [handleApiError, loadMailbox]
  );

  // Initialize Firebase Auth listener on mount
  useEffect(() => {
    let mounted = true;

    getGmailAccessToken().then((existingToken) => {
      if (!mounted) return;
      if (existingToken) {
        setAccessToken(existingToken);
        setNeedsAuth(false);
      }
    });

    const unsubscribe = initGmailAuth(
      (user, token) => {
        if (!mounted) return;
        setGmailUser(user);
        setAccessToken(token);
        setNeedsAuth(false);
        setAuthReady(true);
      },
      () => {
        if (!mounted) return;
        setGmailUser(null);
        setAccessToken(null);
        setProfile(null);
        setNeedsAuth(true);
        setAuthReady(true);
      }
    );

    return () => {
      mounted = false;
      unsubscribe();
    };
  }, []);

  // Load mailbox when authenticated or folder/search changes
  useEffect(() => {
    if (!needsAuth && accessToken) {
      if (!profile) {
        loadProfileAndInbox(accessToken, activeFolder, appliedSearch);
      } else {
        loadMailbox(accessToken, activeFolder, appliedSearch);
      }
    }
  }, [needsAuth, accessToken, activeFolder, appliedSearch, profile, loadProfileAndInbox, loadMailbox]);

  const handleGoogleSignIn = async () => {
    setIsLoggingIn(true);
    setErrorBanner(null);
    try {
      const { user, accessToken: token } = await signInWithGoogleForGmail();
      setGmailUser(user);
      setAccessToken(token);
      setNeedsAuth(false);
      showToast(`Connected Gmail (${user.email || 'Google Account'})`);
      await loadProfileAndInbox(token, activeFolder, appliedSearch);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Google sign-in was cancelled or failed.';
      setErrorBanner(msg);
      showToast('Could not connect Gmail', 'error');
    } finally {
      setIsLoggingIn(false);
    }
  };

  const handleDisconnectGmail = async () => {
    await logoutGmail();
    setGmailUser(null);
    setAccessToken(null);
    setProfile(null);
    setMessages([]);
    setSelectedMessageId(null);
    setSelectedDetail(null);
    setNeedsAuth(true);
    showToast('Disconnected Gmail account');
  };

  const handleSelectMessage = async (msg: GmailMessageSummary) => {
    if (!accessToken) return;
    setSelectedMessageId(msg.id);
    setLoadingDetail(true);
    setErrorBanner(null);
    try {
      const detail = await getGmailMessageDetail(accessToken, msg.id);
      setSelectedDetail(detail);
    } catch (err) {
      handleApiError(err, 'Failed to load email content');
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setSelectedMessageId(null);
    setSelectedDetail(null);
    setAppliedSearch(searchInput.trim());
  };

  const handleClearSearch = () => {
    setSearchInput('');
    setAppliedSearch('');
  };

  const openComposeModal = (prefill?: { to?: string; subject?: string; body?: string }) => {
    setComposeTo(prefill?.to || '');
    setComposeSubject(prefill?.subject || '');
    setComposeBody(prefill?.body || '');
    setComposeOpen(true);
  };

  const handleReply = (detail: GmailMessageDetail) => {
    const replyTo = extractEmailAddress(detail.from);
    const subject = detail.subject.toLowerCase().startsWith('re:')
      ? detail.subject
      : `Re: ${detail.subject}`;
    const quoted = detail.bodyText
      .split('\n')
      .slice(0, 12)
      .map((line) => `> ${line}`)
      .join('\n');

    openComposeModal({
      to: replyTo,
      subject,
      body: `\n\n--- On ${detail.date || 'earlier'}, ${detail.from} wrote ---\n${quoted}`,
    });
  };

  // Request explicit confirmation before sending an email
  const requestSendEmail = () => {
    if (!accessToken) {
      setNeedsAuth(true);
      return;
    }
    const to = composeTo.trim();
    const subject = composeSubject.trim();
    const body = composeBody.trim();

    if (!to || !to.includes('@')) {
      showToast('Please enter a valid recipient email address', 'error');
      return;
    }
    if (!subject) {
      showToast('Please enter an email subject', 'error');
      return;
    }
    if (!body) {
      showToast('Please enter a message body', 'error');
      return;
    }

    setPendingConfirm({
      title: 'Confirm Sending Email via Gmail',
      description:
        'This will immediately send an email from your connected Gmail account. Please double-check the recipient and subject.',
      details: [
        { label: 'From', value: profile?.emailAddress || gmailUser?.email || 'Connected Gmail' },
        { label: 'To', value: to },
        { label: 'Subject', value: subject },
      ],
      confirmLabel: 'Confirm & Send Email',
      variant: 'primary',
      onConfirm: async () => {
        await sendGmailMessage(accessToken, { to, subject, body });
        showToast(`Email sent to ${to}`);
        setComposeOpen(false);
        setComposeTo('');
        setComposeSubject('');
        setComposeBody('');
        if (activeFolder === 'SENT') {
          await loadMailbox(accessToken, activeFolder, appliedSearch);
        }
      },
    });
  };

  // Request explicit confirmation before saving a Gmail draft
  const requestSaveDraft = () => {
    if (!accessToken) {
      setNeedsAuth(true);
      return;
    }
    const to = composeTo.trim();
    const subject = composeSubject.trim() || '(No Subject)';
    const body = composeBody.trim();

    if (!to && !body) {
      showToast('Add a recipient or message before saving a draft', 'error');
      return;
    }

    setPendingConfirm({
      title: 'Save Email as Gmail Draft?',
      description: 'This will create a new draft in your connected Gmail account Drafts folder.',
      details: [
        { label: 'To', value: to || '(No recipient yet)' },
        { label: 'Subject', value: subject },
      ],
      confirmLabel: 'Confirm & Save Draft',
      variant: 'primary',
      onConfirm: async () => {
        await createGmailDraft(accessToken, { to, subject, body });
        showToast('Draft saved to Gmail');
        setComposeOpen(false);
        if (activeFolder === 'DRAFT') {
          await loadMailbox(accessToken, activeFolder, appliedSearch);
        }
      },
    });
  };

  // Request explicit confirmation before toggling Read/Unread status
  const requestToggleRead = (detail: GmailMessageDetail) => {
    if (!accessToken) return;
    const markAsRead = detail.isUnread;
    setPendingConfirm({
      title: markAsRead ? 'Mark Email as Read?' : 'Mark Email as Unread?',
      description: markAsRead
        ? 'This will remove the UNREAD label from this message in Gmail.'
        : 'This will add the UNREAD label to this message in Gmail.',
      details: [
        { label: 'Subject', value: detail.subject },
        { label: 'From', value: detail.from },
      ],
      confirmLabel: markAsRead ? 'Mark as Read' : 'Mark as Unread',
      variant: 'primary',
      onConfirm: async () => {
        await modifyGmailMessageLabels(accessToken, detail.id, {
          addLabelIds: markAsRead ? [] : ['UNREAD'],
          removeLabelIds: markAsRead ? ['UNREAD'] : [],
        });
        setSelectedDetail((prev) =>
          prev && prev.id === detail.id
            ? {
                ...prev,
                isUnread: !markAsRead,
                labelIds: markAsRead
                  ? prev.labelIds.filter((l) => l !== 'UNREAD')
                  : [...prev.labelIds, 'UNREAD'],
              }
            : prev
        );
        setMessages((prev) =>
          prev.map((m) => (m.id === detail.id ? { ...m, isUnread: !markAsRead } : m))
        );
        showToast(markAsRead ? 'Marked as read in Gmail' : 'Marked as unread in Gmail');
      },
    });
  };

  // Request explicit confirmation before archiving a message
  const requestArchiveMessage = (detail: GmailMessageDetail) => {
    if (!accessToken) return;
    setPendingConfirm({
      title: 'Archive Email in Gmail?',
      description: 'This will remove the message from your Gmail Inbox (it remains searchable in All Mail).',
      details: [
        { label: 'Subject', value: detail.subject },
        { label: 'From', value: detail.from },
      ],
      confirmLabel: 'Confirm & Archive',
      variant: 'primary',
      onConfirm: async () => {
        await modifyGmailMessageLabels(accessToken, detail.id, {
          removeLabelIds: ['INBOX'],
        });
        setMessages((prev) => prev.filter((m) => m.id !== detail.id));
        setSelectedMessageId(null);
        setSelectedDetail(null);
        showToast('Email archived in Gmail');
      },
    });
  };

  // Request explicit confirmation before moving a message to Trash
  const requestTrashMessage = (detail: GmailMessageDetail) => {
    if (!accessToken) return;
    setPendingConfirm({
      title: 'Move Email to Gmail Trash?',
      description: 'This will move the selected message to your Gmail Trash folder.',
      details: [
        { label: 'Subject', value: detail.subject },
        { label: 'From', value: detail.from },
      ],
      confirmLabel: 'Move to Trash',
      variant: 'danger',
      onConfirm: async () => {
        await trashGmailMessage(accessToken, detail.id);
        setMessages((prev) => prev.filter((m) => m.id !== detail.id));
        setSelectedMessageId(null);
        setSelectedDetail(null);
        showToast('Email moved to Trash');
      },
    });
  };

  const executePendingConfirmation = async () => {
    if (!pendingConfirm) return;
    setExecutingConfirm(true);
    try {
      await pendingConfirm.onConfirm();
      setPendingConfirm(null);
    } catch (err) {
      handleApiError(err, 'Action could not be completed');
    } finally {
      setExecutingConfirm(false);
    }
  };

  const insertTemplate = (type: 'confirmation' | 'dispatch') => {
    if (type === 'confirmation') {
      setComposeSubject('FarmlyKart Order Confirmation — Fresh Harvest Reserved');
      setComposeBody(
        'Hello,\n\nThank you for shopping with FarmlyKart! We have received your order and confirmed payment.\n\nOur local farmer cooperative is preparing your fresh produce for delivery.\n\nWarm regards,\nFarmlyKart Store Team'
      );
    } else {
      setComposeSubject('FarmlyKart Delivery Update — Your Order Is On The Way');
      setComposeBody(
        'Hello,\n\nYour FarmlyKart order is now out for delivery! Please keep your 4-digit delivery OTP ready for handover.\n\nWarm regards,\nFarmlyKart Delivery Team'
      );
    }
  };

  if (!authReady && needsAuth) {
    return (
      <div className="flex items-center justify-center min-h-[50vh]">
        <Loader2 className="h-7 w-7 animate-spin text-emerald-600" />
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div>
          <h1 className="text-2xl font-extrabold text-gray-900 flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Mail className="h-5 w-5" />
            </span>
            Store Gmail Hub
          </h1>
          <p className="text-sm text-gray-500 mt-1">
            Read customer inquiries, search order confirmations, and send updates directly through your Google Gmail account.
          </p>
        </div>

        {!needsAuth && accessToken && (
          <div className="flex items-center gap-2 flex-wrap">
            <button
              type="button"
              onClick={() => loadMailbox(accessToken, activeFolder, appliedSearch)}
              disabled={loadingMessages}
              className="btn-secondary text-xs px-3 py-2"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingMessages ? 'animate-spin' : ''}`} />
              <span>Refresh</span>
            </button>
            <button
              type="button"
              onClick={() => openComposeModal()}
              className="btn-primary text-xs px-4 py-2"
            >
              <Send className="h-3.5 w-3.5" />
              <span>Compose Email</span>
            </button>
            <button
              type="button"
              onClick={handleDisconnectGmail}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded-xl transition cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" />
              <span>Disconnect</span>
            </button>
          </div>
        )}
      </div>

      {/* Error banner */}
      {errorBanner && (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 flex items-center justify-between gap-3 text-xs text-rose-800">
          <div className="flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <button
            type="button"
            onClick={() => setErrorBanner(null)}
            className="text-rose-500 hover:text-rose-700"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Unauthenticated Connect View */}
      {needsAuth ? (
        <div className="rounded-3xl bg-white border border-gray-200 shadow-xs p-8 md:p-10 max-w-2xl mx-auto text-center space-y-6">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700">
            <Mail className="h-8 w-8" />
          </div>

          <div className="space-y-2">
            <h2 className="text-xl font-extrabold text-gray-900">Connect Your Google Gmail Account</h2>
            <p className="text-sm text-gray-500 max-w-md mx-auto leading-relaxed">
              Sign in with Google to view your inbox, filter FarmlyKart order emails, save drafts, and send customer or store updates without leaving the admin portal.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-left text-xs">
            <div className="rounded-2xl bg-gray-50 border border-gray-100 p-3.5 space-y-1">
              <Inbox className="h-4 w-4 text-emerald-600" />
              <p className="font-bold text-gray-900">Inbox & Order Filter</p>
              <p className="text-gray-500">Quickly search order numbers, UTR references, and replies.</p>
            </div>
            <div className="rounded-2xl bg-gray-50 border border-gray-100 p-3.5 space-y-1">
              <Send className="h-4 w-4 text-emerald-600" />
              <p className="font-bold text-gray-900">Send & Draft Emails</p>
              <p className="text-gray-500">Reply to customers or send order summaries right from Orders.</p>
            </div>
            <div className="rounded-2xl bg-gray-50 border border-gray-100 p-3.5 space-y-1">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              <p className="font-bold text-gray-900">Protected Actions</p>
              <p className="text-gray-500">Every send, archive, or delete asks for your explicit confirmation.</p>
            </div>
          </div>

          <div className="pt-2 flex flex-col items-center gap-3">
            <GoogleSignInButton
              onClick={handleGoogleSignIn}
              loading={isLoggingIn}
              label="Sign in with Google"
            />
            <p className="text-[11px] text-gray-400">
              Your Gmail access token stays strictly in memory for this session and is cleared on disconnect or page reload.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Connected Account Strip + Folder Tabs + Search */}
          <div className="rounded-2xl bg-white border border-gray-200 p-4 shadow-2xs space-y-3">
            <div className="flex items-center justify-between flex-wrap gap-3">
              <div className="flex items-center gap-2.5 text-xs">
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-800 font-bold">
                  <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" />
                  <span>{profile?.emailAddress || gmailUser?.email || 'Connected'}</span>
                </span>
                {typeof profile?.messagesTotal === 'number' && (
                  <span className="text-gray-400 font-medium">
                    {profile.messagesTotal.toLocaleString()} total messages
                  </span>
                )}
              </div>

              <form onSubmit={handleSearchSubmit} className="flex items-center gap-2 w-full sm:w-auto sm:min-w-[300px]">
                <div className="relative flex-1">
                  <Search className="h-3.5 w-3.5 text-gray-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder="Search Gmail (e.g. order, UTR, sender)..."
                    className="input-field !pl-9 !pr-8 !py-2 text-xs w-full"
                  />
                  {(searchInput || appliedSearch) && (
                    <button
                      type="button"
                      onClick={handleClearSearch}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600"
                      title="Clear search"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
                <button type="submit" className="btn-secondary text-xs px-3 py-2 shrink-0">
                  Search
                </button>
              </form>
            </div>

            <div className="flex items-center gap-2 overflow-x-auto scrollbar-hide pt-1 border-t border-gray-100">
              {FOLDER_TABS.map((tab) => {
                const Icon = tab.icon;
                const isActive = activeFolder === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveFolder(tab.id);
                      setSelectedMessageId(null);
                      setSelectedDetail(null);
                    }}
                    className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl text-xs font-bold transition shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-emerald-600 text-white shadow-2xs'
                        : 'bg-gray-50 text-gray-600 hover:bg-gray-100 border border-gray-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
              {appliedSearch && (
                <span className="text-[11px] text-emerald-700 bg-emerald-50 border border-emerald-200 px-2.5 py-1 rounded-lg font-semibold shrink-0">
                  Filter: &ldquo;{appliedSearch}&rdquo;
                </span>
              )}
            </div>
          </div>

          {/* 2-Column Mailbox Layout */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[540px]">
            {/* Message List */}
            <div
              className={`lg:col-span-5 rounded-2xl bg-white border border-gray-200 overflow-hidden flex flex-col ${
                selectedMessageId ? 'hidden lg:flex' : 'flex'
              }`}
            >
              <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/70 flex items-center justify-between">
                <span className="text-xs font-bold text-gray-700 uppercase tracking-wider">
                  {FOLDER_TABS.find((t) => t.id === activeFolder)?.label} ({messages.length})
                </span>
                {loadingMessages && <Loader2 className="h-3.5 w-3.5 animate-spin text-emerald-600" />}
              </div>

              {loadingMessages && messages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-gray-400 gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                  <p className="text-xs font-medium">Loading messages from Gmail...</p>
                </div>
              ) : messages.length === 0 ? (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-gray-400 space-y-2">
                  <Mail className="h-8 w-8 text-gray-300" />
                  <p className="text-sm font-bold text-gray-700">No messages found</p>
                  <p className="text-xs text-gray-400 max-w-xs">
                    {appliedSearch
                      ? 'Try a different search keyword or clear your active filter.'
                      : 'There are no messages in this folder right now.'}
                  </p>
                </div>
              ) : (
                <div className="divide-y divide-gray-100 overflow-y-auto max-h-[600px]">
                  {messages.map((msg) => {
                    const isSelected = selectedMessageId === msg.id;
                    return (
                      <button
                        key={msg.id}
                        type="button"
                        onClick={() => handleSelectMessage(msg)}
                        className={`w-full text-left px-4 py-3 transition hover:bg-gray-50 cursor-pointer block ${
                          isSelected ? 'bg-emerald-50/70 border-l-4 border-l-emerald-600' : ''
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            {msg.isUnread && (
                              <span className="h-2 w-2 rounded-full bg-emerald-600 shrink-0" />
                            )}
                            <p
                              className={`text-xs truncate ${
                                msg.isUnread ? 'font-extrabold text-gray-900' : 'font-semibold text-gray-700'
                              }`}
                            >
                              {msg.from}
                            </p>
                          </div>
                          <span className="text-[11px] text-gray-400 shrink-0">
                            {formatShortDate(msg.date)}
                          </span>
                        </div>
                        <p
                          className={`text-xs mt-1 truncate ${
                            msg.isUnread ? 'font-bold text-gray-900' : 'font-medium text-gray-800'
                          }`}
                        >
                          {msg.subject}
                        </p>
                        <p className="text-[11px] text-gray-500 mt-0.5 line-clamp-2">
                          {msg.snippet}
                        </p>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Email Reader Pane */}
            <div
              className={`lg:col-span-7 rounded-2xl bg-white border border-gray-200 overflow-hidden flex flex-col ${
                selectedMessageId ? 'flex' : 'hidden lg:flex'
              }`}
            >
              {!selectedMessageId ? (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-center text-gray-400 space-y-2">
                  <MailOpen className="h-10 w-10 text-gray-300" />
                  <p className="text-sm font-bold text-gray-700">Select an email to read</p>
                  <p className="text-xs text-gray-400 max-w-xs">
                    Click any message from the list to view full details, reply, archive, or move to trash.
                  </p>
                </div>
              ) : loadingDetail ? (
                <div className="flex-1 flex flex-col items-center justify-center p-10 text-gray-400 gap-2">
                  <Loader2 className="h-6 w-6 animate-spin text-emerald-600" />
                  <p className="text-xs font-medium">Loading message...</p>
                </div>
              ) : selectedDetail ? (
                <>
                  {/* Reader Toolbar */}
                  <div className="px-4 py-3 border-b border-gray-100 bg-gray-50/70 flex items-center justify-between flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedMessageId(null);
                        setSelectedDetail(null);
                      }}
                      className="lg:hidden inline-flex items-center gap-1 text-xs font-bold text-gray-700 hover:text-emerald-700"
                    >
                      <ArrowLeft className="h-4 w-4" /> Back
                    </button>

                    <div className="flex items-center gap-2 flex-wrap ml-auto">
                      <button
                        type="button"
                        onClick={() => handleReply(selectedDetail)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer"
                      >
                        <Reply className="h-3.5 w-3.5" /> Reply
                      </button>

                      <button
                        type="button"
                        onClick={() => requestToggleRead(selectedDetail)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 transition cursor-pointer"
                      >
                        <MailOpen className="h-3.5 w-3.5" />
                        <span>{selectedDetail.isUnread ? 'Mark Read' : 'Mark Unread'}</span>
                      </button>

                      {selectedDetail.labelIds.includes('INBOX') && (
                        <button
                          type="button"
                          onClick={() => requestArchiveMessage(selectedDetail)}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-white border border-gray-200 text-gray-700 hover:bg-gray-50 transition cursor-pointer"
                        >
                          <Archive className="h-3.5 w-3.5" /> Archive
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => requestTrashMessage(selectedDetail)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-rose-50 border border-rose-200 text-rose-700 hover:bg-rose-100 transition cursor-pointer"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> Trash
                      </button>
                    </div>
                  </div>

                  {/* Reader Content */}
                  <div className="p-5 overflow-y-auto space-y-4 flex-1 max-h-[540px]">
                    <div className="space-y-2 pb-4 border-b border-gray-100">
                      <h2 className="text-lg font-extrabold text-gray-900 leading-snug">
                        {selectedDetail.subject}
                      </h2>
                      <div className="text-xs text-gray-600 space-y-1">
                        <p>
                          <span className="font-bold text-gray-400 mr-1.5">From:</span>
                          <span className="font-semibold text-gray-900">{selectedDetail.from}</span>
                        </p>
                        {selectedDetail.to && (
                          <p>
                            <span className="font-bold text-gray-400 mr-1.5">To:</span>
                            <span>{selectedDetail.to}</span>
                          </p>
                        )}
                        {selectedDetail.date && (
                          <p>
                            <span className="font-bold text-gray-400 mr-1.5">Date:</span>
                            <span>{selectedDetail.date}</span>
                          </p>
                        )}
                      </div>
                    </div>

                    <pre className="whitespace-pre-wrap break-words font-sans text-sm text-gray-800 leading-relaxed">
                      {selectedDetail.bodyText || '(Empty message body)'}
                    </pre>
                  </div>
                </>
              ) : null}
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* COMPOSE EMAIL MODAL                                              */}
      {/* ================================================================ */}
      {composeOpen && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
          <div className="w-full max-w-xl rounded-3xl bg-white shadow-2xl border border-gray-200 overflow-hidden my-6">
            <div className="px-6 py-4 border-b border-gray-100 flex items-center justify-between bg-emerald-50/60">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-600 text-white">
                  <Send className="h-4 w-4" />
                </div>
                <div>
                  <h3 className="text-base font-extrabold text-gray-900">Compose Gmail Message</h3>
                  <p className="text-[11px] text-gray-500">
                    Sending as {profile?.emailAddress || gmailUser?.email}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setComposeOpen(false)}
                className="text-gray-400 hover:text-gray-700 p-1 rounded-lg"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              {/* Quick FarmlyKart templates */}
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-gray-400 uppercase tracking-wider">
                  Quick Templates:
                </span>
                <button
                  type="button"
                  onClick={() => insertTemplate('confirmation')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100 transition cursor-pointer"
                >
                  Order Confirmation
                </button>
                <button
                  type="button"
                  onClick={() => insertTemplate('dispatch')}
                  className="px-2.5 py-1 rounded-lg text-[11px] font-semibold bg-teal-50 text-teal-800 border border-teal-200 hover:bg-teal-100 transition cursor-pointer"
                >
                  Delivery Update
                </button>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">To *</label>
                <input
                  type="email"
                  value={composeTo}
                  onChange={(e) => setComposeTo(e.target.value)}
                  placeholder="customer@example.com or manager@farmlykart.com"
                  className="input-field text-sm w-full"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Subject *</label>
                <input
                  type="text"
                  value={composeSubject}
                  onChange={(e) => setComposeSubject(e.target.value)}
                  placeholder="FarmlyKart Order Update"
                  className="input-field text-sm w-full"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">Message *</label>
                <textarea
                  rows={8}
                  value={composeBody}
                  onChange={(e) => setComposeBody(e.target.value)}
                  placeholder="Write your email message..."
                  className="input-field text-sm w-full resize-y"
                />
              </div>

              <div className="flex items-center justify-between flex-wrap gap-2 pt-3 border-t border-gray-100">
                <button
                  type="button"
                  onClick={requestSaveDraft}
                  className="btn-secondary text-xs px-3.5 py-2.5"
                >
                  <Save className="h-3.5 w-3.5" /> Save Draft
                </button>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setComposeOpen(false)}
                    className="btn-secondary text-xs px-4 py-2.5"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={requestSendEmail}
                    className="btn-primary text-xs px-5 py-2.5"
                  >
                    <Send className="h-3.5 w-3.5" /> Review &amp; Send
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================ */}
      {/* MANDATORY CONFIRMATION MODAL FOR ALL MUTATING GMAIL ACTIONS      */}
      {/* ================================================================ */}
      {pendingConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/65 backdrop-blur-xs p-4">
          <div className="w-full max-w-md rounded-3xl bg-white p-6 shadow-2xl border border-gray-200 space-y-4">
            <div className="flex items-start gap-3">
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl ${
                  pendingConfirm.variant === 'danger'
                    ? 'bg-rose-50 text-rose-600'
                    : 'bg-emerald-50 text-emerald-700'
                }`}
              >
                {pendingConfirm.variant === 'danger' ? (
                  <AlertTriangle className="h-5 w-5" />
                ) : (
                  <ShieldCheck className="h-5 w-5" />
                )}
              </div>
              <div className="flex-1 min-w-0">
                <h3 className="text-base font-extrabold text-gray-900">{pendingConfirm.title}</h3>
                <p className="text-xs text-gray-500 mt-1 leading-relaxed">
                  {pendingConfirm.description}
                </p>
              </div>
            </div>

            {pendingConfirm.details && pendingConfirm.details.length > 0 && (
              <div className="rounded-2xl bg-gray-50 border border-gray-200 p-3.5 space-y-1.5 text-xs">
                {pendingConfirm.details.map((item) => (
                  <div key={item.label} className="flex items-start gap-2">
                    <span className="font-bold text-gray-400 w-16 shrink-0">{item.label}:</span>
                    <span className="font-semibold text-gray-900 break-all">{item.value}</span>
                  </div>
                ))}
              </div>
            )}

            <div className="flex items-center justify-end gap-2 pt-2">
              <button
                type="button"
                disabled={executingConfirm}
                onClick={() => setPendingConfirm(null)}
                className="btn-secondary text-xs px-4 py-2.5"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={executingConfirm}
                onClick={executePendingConfirmation}
                className={`inline-flex items-center justify-center gap-1.5 rounded-xl px-4 py-2.5 text-xs font-bold text-white transition cursor-pointer disabled:opacity-60 ${
                  pendingConfirm.variant === 'danger'
                    ? 'bg-rose-600 hover:bg-rose-700'
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {executingConfirm ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Processing...
                  </>
                ) : (
                  <span>{pendingConfirm.confirmLabel}</span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminGmailPage;
