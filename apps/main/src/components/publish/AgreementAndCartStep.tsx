import React, { useCallback, useEffect, useState } from 'react';
import { AstralinkBusyIcon, AstralinkLoader } from '../common/AstralinkLoader';
import { PlanPackageIcon } from '../plans/PlanPackageIcon';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  ExternalLink,
  FileCheck2,
  Lock,
  RefreshCw,
  Wallet,
  Tag,
  X,
} from 'lucide-react';
import type { PublishingPlan } from '../../data/publishingData';
import { useAuth } from '../../context/AuthContext';
import { formatInrAmount } from '../../lib/planCheckout';
import { appOrigin, movedApps } from '../../lib/splitNavigation';
import type { SafePurchaseDraft } from '../../lib/publishOnboarding';
import type { PurchaseIntentRecord } from '../../../server/purchase-intents/types';
import {
  PurchaseIntentClientError,
  applyIntentPromoCodeRequest,
  fetchPurchaseIntentConfig,
  reconcilePublishingCartRequest,
  removeIntentPromoCodeRequest,
  upsertPurchaseIntentRequest,
  verifyPurchaseIntentAgreementRequest,
  type PurchaseIntentConfigResponse,
  type VerifyAgreementResponse,
} from '../../services/purchaseIntentClient';

interface AgreementAndCartStepProps {
  draft: SafePurchaseDraft;
  activePlan?: PublishingPlan;
  onBackToReview: () => void;
  onEditPlan: () => void;
  onOpenCheckout?: (intent: PurchaseIntentRecord) => void;
}

export const AgreementAndCartStep: React.FC<AgreementAndCartStepProps> = ({
  draft,
  activePlan,
  onBackToReview,
  onEditPlan,
  onOpenCheckout,
}) => {
  const { user } = useAuth();

  const [config, setConfig] = useState<PurchaseIntentConfigResponse | null>(null);
  const [intent, setIntent] = useState<PurchaseIntentRecord | null>(null);
  const [syncingIntent, setSyncingIntent] = useState(true);
  const [syncError, setSyncError] = useState<string | null>(null);

  const [agreementIdInput, setAgreementIdInput] = useState('');
  const [verifyingAgreement, setVerifyingAgreement] = useState(false);
  const [verificationResult, setVerificationResult] = useState<VerifyAgreementResponse | null>(
    null,
  );

  const [reconcilingCart, setReconcilingCart] = useState(false);
  const [cartNotice, setCartNotice] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState('');
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoError, setPromoError] = useState<string | null>(null);

  const authorPortalOrigin = appOrigin(movedApps.agreement.origin);
  const canonicalAgreementUrl = authorPortalOrigin
    ? `${authorPortalOrigin}/agreement?ref=${encodeURIComponent(draft.intentRef)}&plan=${encodeURIComponent(draft.planId)}`
    : null;

  const syncIntentWithServer = useCallback(async () => {
    setSyncingIntent(true);
    setSyncError(null);
    setCartNotice(null);
    try {
      const cfg = await fetchPurchaseIntentConfig();
      setConfig(cfg);

      if (!user) {
        setSyncError('Sign in with your Astralink account to link your purchase intent.');
        return;
      }

      const idToken = await user.getIdToken();
      const { intent: synced } = await upsertPurchaseIntentRequest(idToken, {
        intentRef: draft.intentRef,
        planId: draft.planId,
        bookTitle: draft.bookTitle,
        authorName: draft.fullName,
        authorEmail: draft.email,
      });
      setIntent(synced);

      if (cfg.medusaCartConfigured && synced.cart.source !== 'medusa') {
        setReconcilingCart(true);
        try {
          const withCart = await reconcilePublishingCartRequest(idToken, synced.intentRef);
          setIntent(withCart);
        } catch (cartErr) {
          setCartNotice(
            cartErr instanceof Error
              ? cartErr.message
              : 'We could not confirm your plan price. Please try again.',
          );
        } finally {
          setReconcilingCart(false);
        }
      }
    } catch (err) {
      setSyncError(
        err instanceof Error
          ? err.message
          : 'Could not sync your purchase intent right now. Please retry.',
      );
    } finally {
      setSyncingIntent(false);
    }
  }, [user, draft.intentRef, draft.planId, draft.bookTitle, draft.fullName, draft.email]);

  useEffect(() => {
    void syncIntentWithServer();
  }, [syncIntentWithServer]);

  const handleVerifyAgreement = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || verifyingAgreement) return;
    setVerifyingAgreement(true);
    setVerificationResult(null);
    try {
      const idToken = await user.getIdToken();
      const result = await verifyPurchaseIntentAgreementRequest(
        idToken,
        draft.intentRef,
        agreementIdInput.trim(),
      );
      setVerificationResult(result);
      if (result.intent) {
        setIntent(result.intent);
      }
    } catch (err) {
      setVerificationResult({
        allowed: false,
        code: 'SERVICE_UNAVAILABLE',
        message:
          err instanceof Error
            ? err.message
            : 'Could not verify the canonical agreement right now.',
        requiresResigning: false,
      });
    } finally {
      setVerifyingAgreement(false);
    }
  };

  const handleRetryCartSync = async () => {
    if (!user || reconcilingCart) return;
    setReconcilingCart(true);
    setCartNotice(null);
    try {
      const idToken = await user.getIdToken();
      const updated = await reconcilePublishingCartRequest(idToken, draft.intentRef);
      setIntent(updated);
    } catch (err) {
      setCartNotice(
        err instanceof PurchaseIntentClientError
          ? err.message
          : 'We could not confirm the price. The amount shown is an estimate.',
      );
    } finally {
      setReconcilingCart(false);
    }
  };

  const handleApplyPromo = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || promoBusy || !promoInput.trim()) return;
    setPromoBusy(true);
    setPromoError(null);
    try {
      const idToken = await user.getIdToken();
      const updated = await applyIntentPromoCodeRequest(
        idToken,
        draft.intentRef,
        promoInput.trim(),
      );
      setIntent(updated);
      setPromoInput('');
      setVerificationResult(null);
    } catch (err) {
      setPromoError(
        err instanceof PurchaseIntentClientError ? err.message : 'Promo code could not be applied.',
      );
    } finally {
      setPromoBusy(false);
    }
  };

  const handleRemovePromo = async (code: string) => {
    if (!user || promoBusy) return;
    setPromoBusy(true);
    setPromoError(null);
    try {
      const idToken = await user.getIdToken();
      const updated = await removeIntentPromoCodeRequest(idToken, draft.intentRef, code);
      setIntent(updated);
      setVerificationResult(null);
    } catch (err) {
      setPromoError(
        err instanceof PurchaseIntentClientError ? err.message : 'Could not remove promo code.',
      );
    } finally {
      setPromoBusy(false);
    }
  };

  const cart = intent?.cart;
  const isAgreementVerified = Boolean(
    intent?.agreementVerifiedAt && !intent.revalidationRequired && intent.agreementStatus === 'executed',
  );

  return (
    <div className="space-y-6">
      <header className="pb-6 border-b border-[#E2E6EC]">
        
        <h2 className="font-sans text-2xl sm:text-[28px] font-semibold text-[#0A2A66] leading-snug">
          Publishing agreement
        </h2>
        <p className="mt-1.5 text-sm text-[#53647C] leading-relaxed">
          Review and sign your agreement before payment.
        </p>
      </header>

      {syncError && (
        <div
          role="alert"
          className="rounded-xl border border-[#B42318]/30 bg-[#FEF3F2] p-4 flex flex-wrap items-center justify-between gap-3 text-sm text-[#912018]"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{syncError}</p>
          </div>
          <button
            type="button"
            onClick={() => void syncIntentWithServer()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-[#B42318]/30 px-3 py-1.5 text-xs font-semibold text-[#912018] cursor-pointer"
          >
            <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Retry</span>
          </button>
        </div>
      )}

      {/* Bound Intent Header */}
      {syncingIntent && <AstralinkLoader label="Loading agreement" />}
      {!syncingIntent && <div role="status" className="flex items-center gap-2 rounded-xl border border-[#E2E6EC] p-3 text-sm">{isAgreementVerified ? <CheckCircle2 className="size-5 text-[#166534]" aria-hidden="true"/> : <FileCheck2 className="size-5 text-[#53647C]" aria-hidden="true"/>}<span className="font-medium">{isAgreementVerified ? 'Agreement verified' : intent?.revalidationRequired ? 'Agreement needs review again' : 'Agreement pending'}</span></div>}

      {/* PANEL A: CANONICAL DIGITAL PUBLISHING AGREEMENT */}
      <div className="rounded-xl border border-[#E2E6EC] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <FileCheck2 className="w-5 h-5 text-[#0A2A66] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[#0A2A66]">
                Review &amp; sign
              </h3>
              <p className="mt-0.5 text-xs text-[#53647C] leading-relaxed">
                Review your terms in the Author Portal. You can request changes before signing. After signing, enter your agreement reference below.
              </p>
            </div>
          </div>
        </div>

        {config && !config.agreementServiceConfigured && (
          <div className="rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-4 text-xs text-[#53647C] space-y-1.5">
            <p className="font-semibold text-[#1D1D1F]">
              Agreement verification is currently unavailable.
            </p>
            <p className="leading-relaxed">
              Payment is unavailable until agreement verification is restored. Please contact support.
            </p>
          </div>
        )}

        {intent?.revalidationRequired && (
          <div
            role="alert"
            className="rounded-xl border border-[#CE6C2F]/40 bg-[#FAF4EC] p-3.5 text-xs text-[#AD5528]"
          >
            Package or promotion details changed after your previous check. Please review and
            re-verify a matching agreement before proceeding.
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          {canonicalAgreementUrl ? (
            <a
              href={canonicalAgreementUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#0A2A66]/25 bg-white hover:border-[#0A2A66] px-4 py-2 text-sm font-semibold text-[#0A2A66] transition-colors"
            >
              <span>Open publishing agreement</span>
              <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
            </a>
          ) : (
            <span className="text-xs text-[#53647C]">
              The Author Portal is unavailable in this environment.
            </span>
          )}
        </div>

        {/* Server-Side Verification Check Form */}
        <form onSubmit={handleVerifyAgreement} className="pt-3 border-t border-[#E2E6EC] space-y-3">
          <label
            htmlFor="canonical-agreement-id"
            className="block text-xs font-semibold text-[#1D1D1F]"
          >
            Signed agreement reference
          </label>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              id="canonical-agreement-id"
              type="text"
              value={agreementIdInput}
              onChange={(e) => setAgreementIdInput(e.target.value)}
              placeholder="e.g. AGR-2026-XXXXXX"
              className="min-h-11 flex-1 rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-2 text-base sm:text-sm text-[#1D1D1F] placeholder:text-[#53647C]/65 focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#CE6C2F]/35"
            />
            <button
              type="submit"
              disabled={verifyingAgreement || !agreementIdInput.trim()}
              className="inline-flex min-h-11 items-center justify-center gap-1.5 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-4 py-2 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {verifyingAgreement ? <AstralinkBusyIcon /> : <RefreshCw className="size-3.5" aria-hidden="true" />}
              <span>{verifyingAgreement ? 'Verifying…' : 'Verify agreement'}</span>
            </button>
          </div>

          {verificationResult && (
            <div
              role="status"
              className={`rounded-xl p-3.5 text-xs flex items-start gap-2.5 ${
                verificationResult.allowed
                  ? 'border border-[#166534]/25 bg-[#F0FDF4] text-[#166534]'
                  : 'border border-[#B42318]/25 bg-[#FEF3F2] text-[#912018]'
              }`}
            >
              {verificationResult.allowed ? (
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
              )}
              <div>
                <p className="font-semibold">{verificationResult.allowed ? 'Agreement verified' : 'Verification unsuccessful'}</p>
                <p className="mt-0.5">{verificationResult.allowed ? 'Your signed agreement has been verified.' : verificationResult.requiresResigning ? 'Review and sign the updated agreement before continuing.' : 'Check your agreement reference or contact support.'}</p>
              </div>
            </div>
          )}
        </form>
      </div>

      {/* PANEL B: FOCUSED PUBLISHING CART (1 Package per Project, Separate from Bookstore) */}
      <div className="rounded-xl border border-[#E2E6EC] bg-white p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <Wallet className="w-5 h-5 text-[#0A2A66] shrink-0 mt-0.5" aria-hidden="true" />
            <div>
              <h3 className="text-sm font-semibold text-[#0A2A66]">
                Payment summary
              </h3>
              
            </div>
          </div>

          <button
            type="button"
            onClick={onEditPlan}
            className="text-xs font-semibold text-[#0A2A66] hover:text-[#AD5528] cursor-pointer"
          >
            Change package
          </button>
        </div>

        {/* Single Package Line Item */}
        <div className="rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="flex items-center gap-2 text-base font-semibold text-[#0A2A66]"><PlanPackageIcon planId={draft.planId} size={28}/>
              1 × {activePlan?.name || intent?.planName || draft.planId} Publishing Plan
            </p>
            <p className="text-xs text-[#53647C] mt-0.5">
              Project: “{draft.bookTitle}” · {activePlan?.comparison.format || 'Publishing Package'}
            </p>
          </div>
          <div className="text-right font-numeric tabular-nums">
            <div className="text-sm font-bold text-[#1D1D1F]">
              {cart ? formatInrAmount(cart.subtotal) : activePlan?.price || '—'}
            </div>
            <div className="text-[11px] text-[#53647C]">
              {cart?.source === 'medusa' ? 'Confirmed price' : 'Estimate only'}
            </div>
          </div>
        </div>

        {/* Cart Status / Retry Notice */}
        {(cartNotice || (config && !config.medusaCartConfigured)) && (
          <div className="rounded-xl border border-[#E2E6EC] bg-[#F5F6F8] p-3.5 flex flex-wrap items-center justify-between gap-3 text-xs text-[#53647C]">
            <span>
              {cartNotice ||
                'Final pricing is unavailable. The amounts shown are estimates only.'}
            </span>
            <button
              type="button"
              onClick={() => void handleRetryCartSync()}
              disabled={reconcilingCart}
              className="inline-flex items-center gap-1.5 rounded-lg bg-white border border-[#E2E6EC] px-3 py-1.5 text-xs font-semibold text-[#0A2A66] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${reconcilingCart ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              <span>Refresh price</span>
            </button>
          </div>
        )}

        {/* Promo Code Controls (Only when authoritative Medusa cart is active) */}
        {cart?.source === 'medusa' && cart.cartId && (
          <div className="space-y-2.5">
            <form onSubmit={handleApplyPromo} className="flex flex-col sm:flex-row gap-2">
              <div className="relative flex-1">
                <Tag
                  className="w-3.5 h-3.5 text-[#53647C] absolute left-3 top-1/2 -translate-y-1/2"
                  aria-hidden="true"
                />
                <input
                  type="text"
                  value={promoInput}
                  onChange={(e) => setPromoInput(e.target.value.toUpperCase())}
                  placeholder="Promo code"
                  aria-label="Promo code"
                  className="min-h-11 w-full rounded-xl border border-[#E2E6EC] bg-white pl-9 pr-3 py-2 text-base sm:text-sm text-[#1D1D1F] placeholder:text-[#53647C]/65 focus:border-[#0A2A66] focus:outline-none"
                />
              </div>
              <button
                type="submit"
                disabled={promoBusy || !promoInput.trim()}
                className="min-h-11 rounded-xl border border-[#E2E6EC] bg-[#F5F6F8] hover:border-[#0A2A66]/35 px-4 py-2 text-sm font-semibold text-[#0A2A66] cursor-pointer disabled:opacity-50"
              >
                {promoBusy ? 'Applying…' : 'Apply'}
              </button>
            </form>

            {promoError && <p className="text-xs text-[#B42318]">{promoError}</p>}

            {cart.promotions.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {cart.promotions.map((promo) => (
                  <span
                    key={promo.code}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#E2E6EC] bg-[#F5F6F8] px-2.5 py-1 text-xs font-semibold text-[#0A2A66]"
                  >
                    <span>{promo.code}</span>
                    {!promo.isAutomatic && (
                      <button
                        type="button"
                        aria-label={`Remove promo ${promo.code}`}
                        onClick={() => void handleRemovePromo(promo.code)}
                        className="text-[#53647C] hover:text-[#B42318] cursor-pointer"
                      >
                        <X className="w-3 h-3" aria-hidden="true" />
                      </button>
                    )}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Transparent Totals Breakdown */}
        {cart && (
          <dl className="pt-4 border-t border-[#E2E6EC] space-y-2 text-sm font-numeric tabular-nums">
            <div className="flex justify-between text-[#53647C]">
              <span>Plan price</span>
              <span className="font-semibold text-[#1D1D1F]">{formatInrAmount(cart.subtotal)}</span>
            </div>
            {cart.discountTotal > 0 && (
              <div className="flex justify-between text-[#AD5528]">
                <span>Discount</span>
                <span className="font-semibold">−{formatInrAmount(cart.discountTotal)}</span>
              </div>
            )}
            <div className="flex justify-between text-[#53647C]">
              <span>{cart.taxIsEstimate ? 'Estimated Tax / GST' : 'Tax / GST'}</span>
              <span className="font-medium text-[#1D1D1F]">{formatInrAmount(cart.taxTotal)}</span>
            </div>
            <div className="pt-2.5 border-t border-[#E2E6EC] flex justify-between font-bold text-base">
              <span className="text-[#0A2A66]">
                {cart.authoritative ? 'Total' : 'Estimated total'}
              </span>
              <span className="text-[#0A2A66]">{formatInrAmount(cart.total)}</span>
            </div>
          </dl>
        )}
      </div>

      {/* NON-NEGOTIABLE PAYMENT GATE FOOTER */}
      <div className="rounded-xl border border-[#0A2A66]/20 bg-[#F5F6F8] p-4 flex items-start gap-3 text-xs text-[#53647C]">
        <Lock className="w-4 h-4 text-[#0A2A66] shrink-0 mt-0.5" aria-hidden="true" />
        <p className="leading-relaxed">
          Payment requires a signed agreement, confirmed price and an available payment service. Sandbox payments are tests only.
        </p>
      </div>

      <div className="pt-6 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={onBackToReview}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl border border-[#E2E6EC] bg-white hover:border-[#0A2A66]/35 px-4 py-2.5 text-sm font-semibold text-[#1D1D1F] cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" aria-hidden="true" />
            <span>Back to book details</span>
          </button>

        </div>

        {onOpenCheckout && (
          <button
            type="button"
            disabled={!intent || syncingIntent || !isAgreementVerified || !cart?.authoritative || !cart.cartId || promoBusy || reconcilingCart || verifyingAgreement}
            onClick={() => intent && onOpenCheckout(intent)}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer disabled:opacity-50"
          >
            <span>View payment details</span>
            <ArrowRight className="w-4 h-4 shrink-0" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>
  );
};
