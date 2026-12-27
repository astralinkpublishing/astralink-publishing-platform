import { useCallback, useEffect, useMemo, useState } from 'react';
import { FlaskConical, Plus, RefreshCw, ShieldAlert, Trash2 } from 'lucide-react';
import {
  Button as DsButton,
  Input as DsInput,
  Section as DsSection,
  Status as DsStatus,
} from '../../design-system';
import {
  PublishingOperationsAdapter,
  type InternalTestPlanConfig,
} from '../../backend/publishingOperations';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function InternalTestPlanSettingsSection({
  getBearerToken,
  currentUserEmail,
  connected,
}: {
  getBearerToken?: () => Promise<string | null>;
  currentUserEmail?: string;
  connected: boolean;
}) {
  const api = useMemo(
    () => (getBearerToken ? new PublishingOperationsAdapter(getBearerToken) : null),
    [getBearerToken],
  );

  const [config, setConfig] = useState<InternalTestPlanConfig | null>(null);
  const [enabled, setEnabled] = useState(false);
  const [allowedEmails, setAllowedEmails] = useState<string[]>([]);
  const [emailInput, setEmailInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  const loadConfig = useCallback(async () => {
    if (!api || !api.configured || !connected) return;
    setLoading(true);
    setError('');
    try {
      const loaded = await api.getInternalTestPlanConfig();
      setConfig(loaded);
      setEnabled(Boolean(loaded.enabled));
      setAllowedEmails(Array.isArray(loaded.allowedEmails) ? loaded.allowedEmails : []);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not load Internal Test Plan configuration.',
      );
    } finally {
      setLoading(false);
    }
  }, [api, connected]);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const normalizedCurrentEmail = currentUserEmail ? normalizeEmail(currentUserEmail) : '';
  const hasCurrentEmail =
    Boolean(normalizedCurrentEmail) && allowedEmails.includes(normalizedCurrentEmail);

  const dirty = Boolean(
    config &&
      (enabled !== config.enabled ||
        allowedEmails.length !== config.allowedEmails.length ||
        allowedEmails.some((email, idx) => email !== config.allowedEmails[idx])),
  );

  function addEmails(rawText: string) {
    setError('');
    setNotice('');
    const tokens = rawText
      .split(/[\s,;]+/)
      .map(normalizeEmail)
      .filter(Boolean);
    if (!tokens.length) return;
    const invalid = tokens.filter((item) => !EMAIL_RE.test(item));
    if (invalid.length) {
      setError(`Enter valid email addresses (${invalid.slice(0, 3).join(', ')}).`);
      return;
    }
    setAllowedEmails((prev) => {
      const merged = new Set(prev);
      for (const email of tokens) merged.add(email);
      return [...merged].sort();
    });
    setEmailInput('');
  }

  function removeEmail(email: string) {
    setNotice('');
    setAllowedEmails((prev) => prev.filter((item) => item !== email));
  }

  async function saveConfig() {
    if (!api || !api.configured || !connected || saving) return;
    setSaving(true);
    setError('');
    setNotice('');
    try {
      let nextEmails = allowedEmails;
      if (emailInput.trim()) {
        const pending = emailInput
          .split(/[\s,;]+/)
          .map(normalizeEmail)
          .filter(Boolean);
        const invalid = pending.filter((item) => !EMAIL_RE.test(item));
        if (invalid.length) {
          setError(`Enter valid email addresses (${invalid.slice(0, 3).join(', ')}).`);
          setSaving(false);
          return;
        }
        nextEmails = [...new Set([...allowedEmails, ...pending])].sort();
        setAllowedEmails(nextEmails);
        setEmailInput('');
      }
      const saved = await api.updateInternalTestPlanConfig({
        enabled,
        allowedEmails: nextEmails,
      });
      setConfig(saved);
      setEnabled(Boolean(saved.enabled));
      setAllowedEmails(saved.allowedEmails);
      setNotice(
        saved.enabled
          ? `Internal Test Plan enabled for ${saved.allowedEmails.length} authorized test account${saved.allowedEmails.length === 1 ? '' : 's'}.`
          : 'Internal Test Plan disabled. Hidden from all accounts.',
      );
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Could not save Internal Test Plan configuration.',
      );
    } finally {
      setSaving(false);
    }
  }

  const environmentStatus = !connected
    ? { tone: 'neutral' as const, label: 'Sign in as staff to configure' }
    : !api?.configured
      ? { tone: 'warning' as const, label: 'Publishing settings unavailable' }
      : config && !config.environmentAllowed
        ? { tone: 'danger' as const, label: 'Blocked in production' }
        : config?.enabled
          ? { tone: 'success' as const, label: 'Enabled for authorized testers' }
          : { tone: 'neutral' as const, label: 'Disabled' };

  return (
    <DsSection
      id="internal-test-plan-heading"
      title="Internal Test Plan (₹0)"
      description="Control non-production access to the server-authoritative ₹0 test plan (internal_test_v1) for end-to-end agreement, zero-due settlement, and Author Project Workspace testing."
      icon={<FlaskConical size={20} />}
      action={<DsStatus tone={environmentStatus.tone} label={environmentStatus.label} />}
    >
      <div className="space-y-4">
        <div className="rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface-subtle)] p-4 text-[12px] text-[var(--ds-text-muted)] space-y-1.5">
          <p className="font-semibold text-[var(--ds-text)]">
            Test accounts only
          </p>
          <p>
            The ₹0 plan is disabled in production. Tests still require review, both signatures and confirmation of the zero balance. No payment is collected or GST invoice issued.
          </p>
        </div>

        {!connected || !api?.configured ? (
          <div className="flex items-start gap-2.5 rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-3.5 text-[13px] text-[var(--ds-text-muted)]">
            <ShieldAlert size={16} className="mt-0.5 shrink-0 text-[var(--ds-copper)]" />
            <span>
              {!connected
                ? 'Sign in with an authorized Astralink Admin account to manage the Internal Test Plan.'
                : 'The test plan is unavailable here.'}
            </span>
          </div>
        ) : (
          <>
            {config && !config.environmentAllowed && (
              <div
                role="alert"
                className="rounded-[var(--radius-control)] border border-[var(--ds-danger-border)] bg-[var(--ds-danger-bg)] p-3.5 text-[13px] text-[var(--ds-danger-text)]"
              >
                This environment does not allow the Internal Test Plan. Production restrictions cannot be overridden from Admin Settings.
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
              <div className="space-y-0.5">
                <div className="text-[13px] font-semibold text-[var(--ds-text)]">
                  Enable ₹0 Internal Test Plan
                </div>
                <p className="text-[12px] text-[var(--ds-text-muted)]">
                  Only verified accounts listed below will see <code className="font-mono text-[11px]">internal_test_v1</code> alongside commercial publishing plans.
                </p>
              </div>
              <label className="inline-flex cursor-pointer items-center gap-2.5 text-[13px] font-semibold text-[var(--ds-text)]">
                <input
                  type="checkbox"
                  checked={enabled}
                  disabled={loading || saving || Boolean(config && !config.environmentAllowed)}
                  onChange={(e) => {
                    setNotice('');
                    setEnabled(e.target.checked);
                  }}
                  className="size-4 accent-[var(--ds-navy)]"
                />
                <span>{enabled ? 'Enabled' : 'Disabled'}</span>
              </label>
            </div>

            <div className="space-y-3 rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-[13px] font-semibold text-[var(--ds-text)]">
                    Authorized test accounts
                  </h4>
                  <p className="text-[12px] text-[var(--ds-text-muted)]">
                    Add verified Google or email accounts permitted to view and submit the ₹0 test plan.
                  </p>
                </div>
                {normalizedCurrentEmail && !hasCurrentEmail && (
                  <DsButton
                    type="button"
                    variant="secondary"
                    disabled={loading || saving || Boolean(config && !config.environmentAllowed)}
                    onClick={() => addEmails(normalizedCurrentEmail)}
                  >
                    <Plus size={14} /> Add my email ({normalizedCurrentEmail})
                  </DsButton>
                )}
              </div>

              <div className="flex flex-wrap items-end gap-2.5">
                <DsInput
                  label="Test account email"
                  type="email"
                  value={emailInput}
                  onChange={(e) => setEmailInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addEmails(emailInput);
                    }
                  }}
                  placeholder="tester@example.com"
                  wrapperClassName="min-w-[240px] flex-1"
                  disabled={loading || saving || Boolean(config && !config.environmentAllowed)}
                />
                <DsButton
                  type="button"
                  variant="secondary"
                  disabled={
                    loading ||
                    saving ||
                    !emailInput.trim() ||
                    Boolean(config && !config.environmentAllowed)
                  }
                  onClick={() => addEmails(emailInput)}
                >
                  <Plus size={14} /> Add account
                </DsButton>
              </div>

              {allowedEmails.length === 0 ? (
                <p className="text-[12px] text-[var(--ds-text-muted)]">
                  No test accounts authorized yet. Even when enabled, the ₹0 test plan stays hidden until at least one email is listed.
                </p>
              ) : (
                <ul className="divide-y divide-[var(--ds-border-subtle)] rounded-[var(--radius-control)] border border-[var(--ds-border-subtle)] bg-[var(--ds-surface-subtle)]">
                  {allowedEmails.map((email) => (
                    <li
                      key={email}
                      className="flex items-center justify-between gap-2 px-3 py-2 text-[13px]"
                    >
                      <span className="truncate font-mono text-[12px] text-[var(--ds-text)]">
                        {email}
                      </span>
                      <button
                        type="button"
                        onClick={() => removeEmail(email)}
                        disabled={loading || saving}
                        className="inline-flex items-center gap-1 rounded-[var(--radius-control)] px-2 py-1 text-[12px] font-medium text-[var(--ds-danger-text)] hover:bg-[var(--ds-danger-bg)] disabled:opacity-50"
                        aria-label={`Remove ${email}`}
                      >
                        <Trash2 size={13} /> Remove
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {error && (
              <p className="text-[12px] font-medium text-[var(--ds-danger-text)]" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <div role="status">
                <DsStatus tone="success" label={notice} inline />
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2.5">
              <DsButton
                type="button"
                variant="primary"
                disabled={
                  loading ||
                  saving ||
                  Boolean(config && !config.environmentAllowed) ||
                  (!dirty && !emailInput.trim())
                }
                onClick={() => void saveConfig()}
              >
                {saving ? 'Saving…' : 'Save test plan settings'}
              </DsButton>
              <DsButton
                type="button"
                variant="secondary"
                disabled={loading || saving}
                onClick={() => void loadConfig()}
              >
                <RefreshCw size={14} /> {loading ? 'Refreshing…' : 'Refresh'}
              </DsButton>
              {config?.updatedAt && (
                <span className="text-[12px] text-[var(--ds-text-muted)]">
                  Last saved {new Date(config.updatedAt).toLocaleString('en-IN')}
                </span>
              )}
            </div>
          </>
        )}
      </div>
    </DsSection>
  );
}
