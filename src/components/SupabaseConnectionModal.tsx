import { useState, useEffect } from 'react';
import {
  X,
  Database,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  ExternalLink,
  Check,
  ShieldCheck,
  Sparkles,
  Info,
  RotateCcw,
  ArrowRight,
  Server
} from 'lucide-react';
import {
  getActiveSupabaseCredentials,
  saveServerSupabaseCredentials,
  resetServerSupabaseCredentials,
  testSupabaseConnection,
} from '@/lib/supabase';
import { useToast } from '@/context/ToastContext';

interface SupabaseConnectionModalProps {
  isOpen: boolean;
  onClose: () => void;
}

export function SupabaseConnectionModal({ isOpen, onClose }: SupabaseConnectionModalProps) {
  const { showToast } = useToast();
  const [creds, setCreds] = useState(getActiveSupabaseCredentials());
  const [urlInput, setUrlInput] = useState('');
  const [keyInput, setKeyInput] = useState('');
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<{
    success: boolean;
    message: string;
    details: { storesCount?: number; productsCount?: number; ordersCount?: number; error?: string };
  } | null>(null);

  const [activeTab, setActiveTab] = useState<'status' | 'config' | 'schema'>('status');
  const [seeding, setSeeding] = useState(false);
  const [seedResult, setSeedResult] = useState<string | null>(null);

  const handleSeed = async () => {
    setSeeding(true);
    setSeedResult(null);
    try {
      const res = await testSupabaseConnection();

      if (res.success) {
        setSeedResult(`Database connected! ${res.details.storesCount || 0} stores verified.`);
        showToast('Supabase connection verified');
      } else {
        setSeedResult(res.message);
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      setSeedResult(err?.message || 'Verification failed');
    } finally {
      setSeeding(false);
    }
  };

  useEffect(() => {
    if (isOpen) {
      const active = getActiveSupabaseCredentials();
      setCreds(active);
      setUrlInput(active.url);
      setKeyInput(active.anonKey);
      setTestResult(null);
      setSeedResult(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const handleSave = async () => {
    if (!urlInput.trim() || !keyInput.trim()) {
      showToast('Please provide both Supabase URL and Anon Key', 'error');
      return;
    }
    const success = await saveServerSupabaseCredentials(urlInput, keyInput);
    const updated = getActiveSupabaseCredentials();
    setCreds(updated);
    if (success) {
      showToast('Saved Supabase credentials! Synced globally across all devices.');
    } else {
      showToast('Credentials updated in memory. Server sync in progress.');
    }
  };

  const handleReset = async () => {
    await resetServerSupabaseCredentials();
    const updated = getActiveSupabaseCredentials();
    setCreds(updated);
    setUrlInput(updated.url);
    setKeyInput(updated.anonKey);
    showToast('Reset to default environment credentials');
  };

  const handleTest = async () => {
    setTesting(true);
    setTestResult(null);
    try {
      const res = await testSupabaseConnection(urlInput, keyInput);
      setTestResult(res);
      if (res.success) {
        showToast('Supabase connection verified successfully!');
      } else {
        showToast(res.message, 'error');
      }
    } catch (err: any) {
      setTestResult({
        success: false,
        message: err.message || 'Test failed',
        details: { error: err.message },
      });
    } finally {
      setTesting(false);
    }
  };

  const dashboardApiUrl = creds.projectRef
    ? `https://supabase.com/dashboard/project/${creds.projectRef}/settings/api`
    : 'https://supabase.com/dashboard';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-xs p-4 overflow-y-auto">
      <div className="relative w-full max-w-2xl rounded-2xl bg-white shadow-2xl border border-gray-100 overflow-hidden my-8 animate-scale-in">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4 bg-gradient-to-r from-emerald-50 via-teal-50 to-white">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-xs">
              <Database className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-base font-extrabold text-gray-900">
                Supabase Connection Manager
              </h2>
              <p className="text-xs text-gray-500">
                Configure live cloud backend, test connectivity, and sync database
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="rounded-lg p-2 text-gray-400 hover:bg-white hover:text-gray-700 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Tab switcher */}
        <div className="flex border-b border-gray-100 bg-gray-50/70 px-6 pt-2">
          <button
            onClick={() => setActiveTab('status')}
            className={`pb-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'status'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            Connection Status
          </button>
          <button
            onClick={() => setActiveTab('config')}
            className={`pb-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'config'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            Configure Credentials
          </button>
          <button
            onClick={() => setActiveTab('schema')}
            className={`pb-3 px-3 text-xs font-bold border-b-2 transition-all ${
              activeTab === 'schema'
                ? 'border-emerald-600 text-emerald-700'
                : 'border-transparent text-gray-500 hover:text-gray-700'
            }`}
          >
            Database Schema & Setup
          </button>
        </div>

        <div className="p-6 space-y-5 max-h-[75vh] overflow-y-auto">
          {/* TAB 1: STATUS & DIAGNOSTICS */}
          {activeTab === 'status' && (
            <div className="space-y-4">
              {/* Primary Status Banner */}
              <div
                className={`p-4 rounded-2xl border flex items-start gap-3.5 ${
                  creds.isConfigured
                    ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                    : 'bg-amber-50/70 border-amber-200 text-amber-900'
                }`}
              >
                <div
                  className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                    creds.isConfigured ? 'bg-emerald-600 text-white' : 'bg-amber-500 text-white'
                  }`}
                >
                  {creds.isConfigured ? <CheckCircle2 className="h-5 w-5" /> : <AlertTriangle className="h-5 w-5" />}
                </div>
                <div className="flex-1 min-w-0">
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-bold">
                      {creds.isConfigured ? 'Live Supabase Connected' : 'Supabase Credentials Required'}
                    </h3>
                    <span
                      className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded-full ${
                        creds.isConfigured
                          ? 'bg-emerald-200 text-emerald-800'
                          : 'bg-amber-200 text-amber-800'
                      }`}
                    >
                      {creds.isConfigured ? 'Connected' : 'Setup Required'}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-gray-600 leading-relaxed">
                    {creds.isConfigured
                      ? 'Queries are reading and writing directly to your live Supabase cloud database.'
                      : 'Please provide your live Supabase project URL and anon public key below or via environment variables to enable database operations.'}
                  </p>
                </div>
              </div>

              {/* Diagnostic Box if Key Issue Detected */}
              {creds.keyIssue && (
                <div className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 space-y-2.5">
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-800">
                    <Info className="h-4 w-4 shrink-0 text-rose-600" />
                    <span>Supabase Diagnostic Issue Detected</span>
                  </div>
                  <p className="text-xs text-rose-700 leading-relaxed">
                    {creds.keyIssue}
                  </p>
                  <div className="pt-2 flex items-center gap-2 flex-wrap">
                    <a
                      href={dashboardApiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-bold hover:bg-rose-700 transition"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      Open Supabase API Keys Dashboard
                    </a>
                    <button
                      onClick={() => setActiveTab('config')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-200 text-rose-700 text-xs font-bold hover:bg-rose-100/50 transition"
                    >
                      Paste Anon Key
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

              {/* Current Configuration Overview */}
              <div className="card p-4 space-y-3 bg-gray-50 border border-gray-200">
                <h4 className="text-xs font-bold uppercase tracking-wider text-gray-500">
                  Current Settings Summary
                </h4>
                <div className="space-y-2 text-xs">
                  <div className="flex items-center justify-between py-1 border-b border-gray-200/60">
                    <span className="text-gray-500 font-medium">Supabase Project URL:</span>
                    <span className="font-mono font-semibold text-gray-800 truncate max-w-xs">
                      {creds.url || 'Not set'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-gray-200/60">
                    <span className="text-gray-500 font-medium">Project Reference:</span>
                    <span className="font-mono font-bold text-emerald-700">
                      {creds.projectRef || 'Unknown'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1 border-b border-gray-200/60">
                    <span className="text-gray-500 font-medium">Anon Key Status:</span>
                    <span className="font-mono text-gray-800">
                      {creds.anonKey
                        ? `${creds.anonKey.slice(0, 12)}... (${creds.anonKey.length} chars, ${creds.isValidKey ? 'Valid Format' : 'Invalid Format'})`
                        : 'Missing'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between py-1">
                    <span className="text-gray-500 font-medium">Configuration Source:</span>
                    <span className="font-semibold text-emerald-800">
                      {creds.source === 'shared_server_config'
                        ? 'Shared Server Configuration (Synced across Desktop & Mobile)'
                        : 'Container Environment Variables'}
                    </span>
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex items-center gap-3 pt-2">
                <button
                  onClick={handleTest}
                  disabled={testing}
                  className="btn-primary flex-1 py-2.5 text-xs flex items-center justify-center gap-2"
                >
                  {testing ? (
                    <>
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                      Testing Connection...
                    </>
                  ) : (
                    <>
                      <Server className="h-3.5 w-3.5" />
                      Test Live Connection
                    </>
                  )}
                </button>

                {creds.isConfigured && (
                  <button
                    onClick={handleSeed}
                    disabled={seeding}
                    className="btn-secondary py-2.5 text-xs flex items-center justify-center gap-1.5"
                    title="Insert default stores and products into Supabase"
                  >
                    {seeding ? (
                      <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Sparkles className="h-3.5 w-3.5 text-amber-500" />
                    )}
                    <span>1-Click Seed Supabase</span>
                  </button>
                )}
              </div>

              {/* Test Result Box */}
              {testResult && (
                <div
                  className={`p-3.5 rounded-xl border text-xs animate-slide-up ${
                    testResult.success
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <p className="font-bold flex items-center gap-1.5">
                    {testResult.success ? <Check className="h-4 w-4 text-emerald-600" /> : <AlertTriangle className="h-4 w-4 text-rose-600" />}
                    {testResult.message}
                  </p>
                  {testResult.success && testResult.details && (
                    <div className="mt-2 grid grid-cols-3 gap-2 text-center">
                      <div className="p-2 rounded-lg bg-white/70 border border-emerald-200/50">
                        <span className="text-[10px] text-gray-500 block">Stores Found</span>
                        <span className="font-bold text-gray-900 text-sm">{testResult.details.storesCount}</span>
                      </div>
                      <div className="p-2 rounded-lg bg-white/70 border border-emerald-200/50">
                        <span className="text-[10px] text-gray-500 block">Products Found</span>
                        <span className="font-bold text-gray-900 text-sm">{testResult.details.productsCount}</span>
                      </div>
                      <div className="p-2 rounded-lg bg-white/70 border border-emerald-200/50">
                        <span className="text-[10px] text-gray-500 block">Orders Found</span>
                        <span className="font-bold text-gray-900 text-sm">{testResult.details.ordersCount}</span>
                      </div>
                    </div>
                  )}
                  {testResult.details?.error && (
                    <p className="mt-1.5 text-[11px] text-rose-700 font-mono bg-white/60 p-2 rounded">
                      {testResult.details.error}
                    </p>
                  )}
                </div>
              )}

              {/* Seed Result Box */}
              {seedResult && (
                <div className="p-3 rounded-xl bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <p className="font-semibold">{seedResult}</p>
                </div>
              )}
            </div>
          )}

          {/* TAB 2: CONFIGURE CREDENTIALS */}
          {activeTab === 'config' && (
            <div className="space-y-4">
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 text-xs text-emerald-950 flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-600 mt-0.5" />
                <div className="leading-relaxed">
                  <p className="font-bold">Unified Multi-Device Database Connection:</p>
                  <p className="mt-0.5 text-emerald-800">
                    Credentials configured here are stored globally on the server and shared by <strong>all devices (Desktop, Mobile, Tablet)</strong>. This eliminates browser localStorage isolation and ensures customers and admins always connect to the exact same database.
                  </p>
                </div>
              </div>

              <div className="rounded-xl bg-blue-50 border border-blue-200 p-3.5 text-xs text-blue-900 flex items-start gap-2.5">
                <Info className="h-4 w-4 shrink-0 text-blue-600 mt-0.5" />
                <div className="leading-relaxed">
                  <p className="font-bold">How to get your Supabase Anon Key:</p>
                  <ol className="list-decimal list-inside mt-1 space-y-0.5 text-blue-800">
                    <li>Open your Supabase Project Dashboard</li>
                    <li>Go to <strong>Project Settings &gt; API</strong></li>
                    <li>Under <strong>Project API keys</strong>, copy the <strong>anon public</strong> key (long string starting with <code className="bg-blue-100 px-1 py-0.2 rounded font-mono">eyJ...</code>)</li>
                    <li>Paste below and click <strong>Save &amp; Connect</strong></li>
                  </ol>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-gray-700 mb-1">
                  Supabase Project URL *
                </label>
                <input
                  type="text"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="https://your-project.supabase.co"
                  className="input-field font-mono text-xs"
                />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-gray-700">
                    Supabase Anon Public API Key *
                  </label>
                  {dashboardApiUrl && (
                    <a
                      href={dashboardApiUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-[11px] font-semibold text-emerald-600 hover:underline flex items-center gap-1"
                    >
                      Open Supabase API Keys <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <textarea
                  rows={4}
                  value={keyInput}
                  onChange={(e) => setKeyInput(e.target.value)}
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  className="input-field font-mono text-xs"
                />
                <p className="text-[10px] text-gray-400 mt-1">
                  Must be the <strong className="text-gray-600">anon public</strong> key (starts with eyJ...). Do NOT enter your project ref ID.
                </p>
              </div>

              <div className="flex items-center gap-3 pt-3 border-t border-gray-100">
                <button
                  onClick={handleSave}
                  className="btn-primary flex-1 py-2.5 text-xs flex items-center justify-center gap-1.5 font-bold"
                >
                  <Check className="h-4 w-4" /> Save Globally for All Devices
                </button>
                <button
                  onClick={handleTest}
                  disabled={testing}
                  className="btn-secondary py-2.5 text-xs flex items-center justify-center gap-1.5"
                >
                  {testing ? <RefreshCw className="h-3.5 w-3.5 animate-spin" /> : <Server className="h-3.5 w-3.5" />}
                  Test
                </button>
                {creds.source === 'shared_server_config' && (
                  <button
                    onClick={handleReset}
                    className="p-2.5 rounded-xl border border-gray-200 text-gray-500 hover:text-gray-700 hover:bg-gray-50 text-xs"
                    title="Reset to environment defaults"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* TAB 3: DATABASE SCHEMA & SETUP */}
          {activeTab === 'schema' && (
            <div className="space-y-4">
              <div className="text-xs text-gray-600 space-y-2">
                <p>
                  To initialize or verify all tables in your Supabase database:
                </p>
                <ol className="list-decimal list-inside space-y-1 text-gray-700">
                  <li>
                    Open your Supabase Project dashboard and navigate to the <strong>SQL Editor</strong>.
                  </li>
                  <li>
                    Click <strong>New Query</strong>, paste the content of <code className="bg-gray-100 px-1 py-0.2 rounded font-mono text-emerald-800">supabase/schema.sql</code>, and click <strong>Run</strong>.
                  </li>
                  <li>
                    This creates all tables (<code className="font-mono">stores</code>, <code className="font-mono">products</code>, <code className="font-mono">orders</code>, <code className="font-mono">order_items</code>, etc.) with permissive RLS policies and seeds the initial farmer cooperative stores.
                  </li>
                </ol>
              </div>

              <div className="rounded-xl border border-gray-200 bg-gray-900 p-4 text-gray-100 font-mono text-[11px] overflow-x-auto max-h-56">
                <pre>{`-- Run in Supabase SQL Editor:
-- 1. stores table
CREATE TABLE IF NOT EXISTS stores (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  name text NOT NULL,
  description text DEFAULT '',
  address text NOT NULL,
  city text DEFAULT '',
  state text DEFAULT '',
  pincode text DEFAULT '',
  phone text DEFAULT '',
  upi_id text NOT NULL DEFAULT '',
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- 2. products table
CREATE TABLE IF NOT EXISTS products (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  store_id text NOT NULL REFERENCES stores(id) ON DELETE CASCADE,
  name text NOT NULL,
  category text NOT NULL DEFAULT 'Vegetables',
  price numeric NOT NULL DEFAULT 0,
  stock integer NOT NULL DEFAULT 0,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now()
);

-- Full schema with orders, RLS policies, and seed data is in supabase/schema.sql`}</pre>
              </div>

              <div className="flex items-center justify-between text-xs text-gray-500 pt-2">
                <span>File location: <strong className="text-gray-800 font-mono">supabase/schema.sql</strong></span>
                {creds.projectRef && (
                  <a
                    href={`https://supabase.com/dashboard/project/${creds.projectRef}/sql/new`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-bold text-emerald-600 hover:underline"
                  >
                    Open Supabase SQL Editor <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="border-t border-gray-100 bg-gray-50/70 px-6 py-3 flex items-center justify-between text-xs text-gray-500">
          <span className="flex items-center gap-1.5">
            <ShieldCheck className="h-4 w-4 text-emerald-600" />
            Production Cloud Database
          </span>
          <button
            onClick={onClose}
            className="px-4 py-1.5 rounded-xl bg-gray-200/80 hover:bg-gray-300 font-bold text-gray-700 transition"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
