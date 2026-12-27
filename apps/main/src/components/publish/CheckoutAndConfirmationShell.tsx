import { AstralinkBusyIcon } from '../common/AstralinkLoader';
import { PlanPackageIcon } from '../plans/PlanPackageIcon';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Clock,
  ExternalLink,
  HelpCircle,
  Lock,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import type { PageId, PublishingPlan } from '../../data/publishingData';
import type { PurchaseIntentRecord } from '../../../server/purchase-intents/types';
import type { DownstreamStepRecord } from '../../../server/zoho-payments/reconciliation';
import { useAuth } from '../../context/AuthContext';
import { formatInrAmount } from '../../lib/planCheckout';
import {
  isValidContactNumber,
  isValidEmail,
  type EphemeralBillingDetails,
  type SafePurchaseDraft,
} from '../../lib/publishOnboarding';
import {
  ZohoCheckoutError,
  cancelUnpaidPaymentSession,
  createPlanPaymentSession,
  fetchPlanOrderStatus,
  fetchZohoPublicConfig,
  generateCheckoutIdempotencyKey,
  openZohoCheckoutWidget,
  retryOrderDownstreamSync,
  verifyPlanPaymentOnServer,
  type VerifiedPlanPaymentReceipt,
  type ZohoPublicConfig,
} from '../../services/zohoPaymentsClient';

const WHATSAPP_HELP_URL = 'https://wa.me/917375070711';

interface CheckoutAndConfirmationShellProps {
  draft: SafePurchaseDraft;
  intent: PurchaseIntentRecord;
  activePlan?: PublishingPlan;
  ephemeralBilling: EphemeralBillingDetails;
  onChangeBilling: (next: EphemeralBillingDetails) => void;
  onBackToAgreement: () => void;
  onNavigate: (page: PageId) => void;
}

function renderSyncStatusLabel(step?: DownstreamStepRecord): {
  label: string;
  tone: 'ok' | 'warn' | 'muted';
} {
  if (!step || step.status === 'not_started') {
    return { label: 'Pending', tone: 'muted' };
  }
  if (step.status === 'synced') {
    return { label: step.reference ? `Available (${step.reference})` : 'Verified', tone: 'ok' };
  }
  if (step.status === 'failed') {
    return { label: 'Needs attention', tone: 'warn' };
  }
  return { label: 'Unavailable', tone: 'muted' };
}

export const CheckoutAndConfirmationShell: React.FC<CheckoutAndConfirmationShellProps> = ({
  draft,
  intent,
  activePlan,
  ephemeralBilling,
  onChangeBilling,
  onBackToAgreement,
  onNavigate,
}) => {
  const { user } = useAuth();

  const [zohoConfig, setZohoConfig] = useState<ZohoPublicConfig | null>(null);
  const [loadingConfig, setLoadingConfig] = useState(true);
  const [configError, setConfigError] = useState<string | null>(null);

  const [billingError, setBillingError] = useState<string | null>(null);
  const [checkoutBusy, setCheckoutBusy] = useState(false);
  const [checkoutBanner, setCheckoutBanner] = useState<{
    tone: 'error' | 'warning' | 'info';
    title: string;
    detail: string;
  } | null>(null);

  // Authoritative order state returned ONLY by server verification/status APIs
  const [orderState, setOrderState] = useState<VerifiedPlanPaymentReceipt | null>(null);
  const [refreshingOrder, setRefreshingOrder] = useState(false);
  const [retryingSync, setRetryingSync] = useState(false);

  // Per-attempt idempotency key; preserved across accidental double-clicks and rotated only after cancel/fail/expiry
  const idempotencyKeyRef = useRef<string>(generateCheckoutIdempotencyKey(intent.intentRef));

  const loadConfig = useCallback(async () => {
    setLoadingConfig(true);
    setConfigError(null);
    try {
      const cfg = await fetchZohoPublicConfig();
      setZohoConfig(cfg);
    } catch (err) {
      setConfigError(
        err instanceof Error
          ? err.message
          : 'Could not verify payment gateway readiness right now.',
      );
    } finally {
      setLoadingConfig(false);
    }
  }, []);

  useEffect(() => {
    void loadConfig();
  }, [loadConfig]);

  const isAgreementVerified = Boolean(
    intent.agreementVerifiedAt &&
      !intent.revalidationRequired &&
      intent.agreementStatus === 'executed' &&
      intent.agreementId,
  );
  const isCartAuthoritative = Boolean(
    intent.cart.source === 'medusa' && intent.cart.cartId && intent.cart.authoritative,
  );
  const isZohoSandboxReady = Boolean(zohoConfig?.configured && zohoConfig.env === 'sandbox');
  const awaitingPaymentConfirmation = orderState?.status === 'pending' || (orderState?.status === 'paid' && !orderState.verified);
  const canLaunchSandboxCheckout =
    Boolean(user) && isAgreementVerified && isCartAuthoritative && isZohoSandboxReady && !awaitingPaymentConfirmation;

  const validateBillingBeforePay = (): boolean => {
    if (draft.fullName.trim().length < 2) {
      setBillingError('Author full name is required before checkout.');
      return false;
    }
    if (!isValidEmail(draft.email)) {
      setBillingError('A valid author email address is required before checkout.');
      return false;
    }
    if (!isValidContactNumber(draft.phone)) {
      setBillingError('A valid 7 to 15 digit mobile number is required before checkout.');
      return false;
    }
    setBillingError(null);
    return true;
  };

  const handleStartSandboxPayment = async () => {
    if (!user || checkoutBusy || !zohoConfig || awaitingPaymentConfirmation) return;
    if (!validateBillingBeforePay()) return;
    if (!canLaunchSandboxCheckout || !intent.agreementId || !intent.cart.cartId) {
      setCheckoutBanner({
        tone: 'warning',
        title: 'Required server verification gates are not ready',
        detail:
          'Checkout remains locked until your canonical agreement, authoritative Medusa cart, and Zoho Payments sandbox credentials are all verified server-side.',
      });
      return;
    }

    setCheckoutBusy(true);
    setCheckoutBanner(null);

    let createdOrderId = '';
    try {
      const idToken = await user.getIdToken();
      const session = await createPlanPaymentSession({
        idToken,
        idempotencyKey: idempotencyKeyRef.current,
        planId: intent.planId,
        intentRef: intent.intentRef,
        agreementId: intent.agreementId,
        medusaCartId: intent.cart.cartId,
        customer: {
          name: draft.fullName.trim(),
          email: draft.email.trim(),
          phone: draft.phone.trim(),
          whatsapp: draft.useMobileForWhatsApp ? draft.phone.trim() : draft.whatsapp.trim(),
          billingAddress: ephemeralBilling.billingAddress.trim() || undefined,
          bookTitle: draft.bookTitle.trim(),
          manuscriptStatus: draft.manuscriptStatus,
          genre: draft.genre || undefined,
          language: draft.language || undefined,
          penName: draft.penName || undefined,
          wordCount: draft.wordCount || undefined,
          publishTimeline: draft.publishTimeline || undefined,
          message: draft.manuscriptNote || undefined,
        },
      });
      createdOrderId = session.orderId;

      const widgetOutcome = await openZohoCheckoutWidget({
        config: zohoConfig,
        session,
        customer: {
          name: draft.fullName.trim(),
          email: draft.email.trim(),
          phone: draft.phone.trim(),
        },
      });

      // Never trust browser callback alone — verify signature & payment status server-side
      const verified = await verifyPlanPaymentOnServer({
        idToken,
        orderId: session.orderId,
        paymentId: widgetOutcome.paymentId,
        paymentsSessionId: session.paymentsSessionId,
        signature: widgetOutcome.signature,
      });

      setOrderState(verified);
      if (verified.status === 'pending') {
        setCheckoutBanner({
          tone: 'info',
          title: 'Payment confirmation is pending',
          detail:
            'Your payment is awaiting final confirmation from Zoho Payments. Refresh status below instead of paying again.',
        });
      }
    } catch (err) {
      if (err instanceof ZohoCheckoutError) {
        if (err.code === 'INTENT_ALREADY_PAID' && err.order) {
          setOrderState(err.order);
          return;
        }
        if (err.order) {
          setOrderState(err.order);
        }
        if (err.code === 'widget_closed' && createdOrderId && user) {
          const idToken = await user.getIdToken().catch(() => '');
          if (idToken) {
            const cancelled = await cancelUnpaidPaymentSession(idToken, createdOrderId);
            if (cancelled) setOrderState(cancelled);
          }
          idempotencyKeyRef.current = generateCheckoutIdempotencyKey(intent.intentRef);
          setCheckoutBanner({
            tone: 'warning',
            title: 'Payment cancelled before completion',
            detail: err.message,
          });
          return;
        }
        if (
          err.code === 'session_expired' ||
          err.code === 'invalid_payment_session' ||
          err.code === 'PAYMENT_FAILED' ||
          err.code === 'PAYMENT_EXPIRED' ||
          err.code === 'PAYMENT_CANCELLED'
        ) {
          idempotencyKeyRef.current = generateCheckoutIdempotencyKey(intent.intentRef);
        }
        setCheckoutBanner({
          tone: 'error',
          title: 'Checkout could not be completed',
          detail: err.message,
        });
      } else {
        setCheckoutBanner({
          tone: 'error',
          title: 'Checkout interrupted',
          detail:
            err instanceof Error
              ? err.message
              : 'Unable to complete checkout right now. Please try again.',
        });
      }
    } finally {
      setCheckoutBusy(false);
    }
  };

  const handleRefreshOrderStatus = async () => {
    if (!user || !orderState?.orderId || refreshingOrder) return;
    setRefreshingOrder(true);
    try {
      const idToken = await user.getIdToken();
      const latest = await fetchPlanOrderStatus(idToken, orderState.orderId);
      setOrderState(latest);
      if (latest.status === 'paid') {
        setCheckoutBanner(null);
      }
    } catch (err) {
      setCheckoutBanner({
        tone: 'error',
        title: 'Could not refresh status',
        detail: err instanceof Error ? err.message : 'Please try again in a moment.',
      });
    } finally {
      setRefreshingOrder(false);
    }
  };

  const handleRetryDownstreamSync = async () => {
    if (!user || !orderState?.orderId || retryingSync) return;
    setRetryingSync(true);
    try {
      const idToken = await user.getIdToken();
      const updated = await retryOrderDownstreamSync(idToken, orderState.orderId);
      setOrderState(updated);
    } catch (err) {
      setCheckoutBanner({
        tone: 'error',
        title: 'Sync retry could not finish',
        detail: err instanceof Error ? err.message : 'Please try again shortly.',
      });
    } finally {
      setRetryingSync(false);
    }
  };

  const isConfirmedPaid = Boolean(orderState?.verified && orderState.status === 'paid');
  const hasRecoverableSyncIssue = Boolean(
    isConfirmedPaid &&
      orderState?.downstreamSync &&
      (orderState.downstreamSync.medusaOrder.status === 'failed' ||
        orderState.downstreamSync.zohoBooksInvoice.status === 'failed' ||
        orderState.downstreamSync.ppmsOnboarding.status === 'failed'),
  );

  return (
    <div className="bg-[#F5F6F8] text-[#1D1D1F]">
      {/* Distraction-Free Checkout Top Bar (Official Logo + Back + Help) */}
      <header className="bg-white border-b border-[#E2E6EC]">
        <div className="max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-8 min-h-16 flex items-center justify-between gap-2">
          <div className="flex items-center gap-3 min-w-0">
            <span className="text-sm font-semibold text-[#53647C] truncate">
              {isConfirmedPaid ? 'Payment confirmation' : 'Payment'}
            </span>
          </div>

          <div className="flex items-center gap-4 shrink-0 text-xs font-semibold">
            {!isConfirmedPaid && (
              <button
                type="button"
                onClick={onBackToAgreement}
                className="inline-flex items-center gap-1.5 text-[#53647C] hover:text-[#0A2A66] cursor-pointer whitespace-nowrap"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Back</span>
              </button>
            )}
            <a
              href={`${WHATSAPP_HELP_URL}?text=${encodeURIComponent(
                `Hello Astralink Support, I need help with checkout intent ${intent.intentRef}.`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-[#0A2A66] hover:text-[#AD5528] whitespace-nowrap"
            >
              <HelpCircle className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Help</span>
            </a>
          </div>
        </div>
      </header>

      <main className="max-w-[1120px] mx-auto px-4 sm:px-6 lg:px-8 py-8 sm:py-12">
        {isConfirmedPaid && orderState ? (
          /* VERIFIED CONFIRMATION SHELL (Only shown when server confirms status === 'paid') */
          <div className="max-w-[680px] mx-auto space-y-6">
            <section className="rounded-2xl bg-white border border-[#E2E6EC] p-6 sm:p-8 space-y-6">
              <div className="flex flex-col items-center text-center gap-3 pb-6 border-b border-[#E2E6EC]">
                <CheckCircle2 className="w-12 h-12 text-[#166534] shrink-0 mt-0.5" aria-hidden="true" />
                <div>
                  {orderState.env === 'sandbox' && <p className="text-sm font-medium text-[#AD5528]">Test payment — no real money collected</p>}
                  <h1 className="mt-1 font-serif text-2xl sm:text-3xl font-bold text-[#0A2A66]">
                    {orderState.env === 'sandbox' ? 'Test payment confirmed' : 'Payment confirmed'}
                  </h1>
                  <p className="mt-1.5 text-sm text-[#53647C] leading-relaxed">
                    {orderState.env === 'sandbox' ? 'Your test order has been recorded.' : 'Your publishing order has been received.'}
                  </p>
                </div>
              </div>

              {/* Authoritative Reference Grid */}
              <dl className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs bg-[#F5F6F8] border border-[#E2E6EC] rounded-xl p-4 font-numeric tabular-nums">
                <div>
                  <dt className="text-[#53647C] uppercase tracking-[0.08em] font-semibold">
                    Order reference
                  </dt>
                  <dd className="mt-1 text-sm font-bold text-[#0A2A66]">{orderState.orderId}</dd>
                </div>
                <div>
                  <dt className="text-[#53647C] uppercase tracking-[0.08em] font-semibold">
                    Payment reference
                  </dt>
                  <dd className="mt-1 text-sm font-semibold text-[#1D1D1F]">
                    {orderState.paymentId || 'Verified'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#53647C] uppercase tracking-[0.08em] font-semibold">
                    Agreement reference
                  </dt>
                  <dd className="mt-1 font-semibold text-[#1D1D1F]">
                    {orderState.agreementId || intent.agreementId}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#53647C] uppercase tracking-[0.08em] font-semibold">
                    Amount confirmed
                  </dt>
                  <dd className="mt-1 text-sm font-bold text-[#0A2A66]">
                    {formatInrAmount(orderState.totalAmount)} ({orderState.currency})
                  </dd>
                </div>
              </dl>

              {/* Honest Downstream Fulfillment Statuses (Never Fabricated) */}
              <div className="space-y-3">
                <h2 className="text-xs font-semibold uppercase tracking-[0.12em] text-[#53647C]">
                  Your order and documents
                </h2>
                <div className="divide-y divide-[#E2E6EC] rounded-xl border border-[#E2E6EC] bg-white">
                  {[
                    {
                      title: 'Publishing order',
                      step: orderState.downstreamSync?.medusaOrder,
                    },
                    {
                      title: 'Invoice',
                      step: orderState.downstreamSync?.zohoBooksInvoice,
                    },
                    {
                      title: 'Author Portal setup',
                      step: orderState.downstreamSync?.ppmsOnboarding,
                    },
                  ].map((item) => {
                    const display = renderSyncStatusLabel(item.step);
                    return (
                      <div
                        key={item.title}
                        className="p-4 flex flex-wrap items-center justify-between gap-2 text-xs"
                      >
                        <div>
                          <p className="font-semibold text-[#1D1D1F]">{item.title}</p>
                          {item.step?.lastError && item.step.status !== 'synced' && (
                            <p className="mt-0.5 text-[#53647C]">This record is not ready yet.</p>
                          )}
                        </div>
                        <div className="flex items-center gap-3">
                          <span
                            className={`font-semibold ${
                              display.tone === 'ok'
                                ? 'text-[#166534]'
                                : display.tone === 'warn'
                                  ? 'text-[#AD5528]'
                                  : 'text-[#53647C]'
                            }`}
                          >
                            {display.label}
                          </span>
                          {item.step?.url && item.step.status === 'synced' && (
                            <a
                              href={item.step.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-[#0A2A66] hover:text-[#AD5528]"
                            >
                              <span>View</span>
                              <ExternalLink className="w-3 h-3" aria-hidden="true" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {hasRecoverableSyncIssue && (
                  <div className="rounded-xl border border-[#CE6C2F]/35 bg-[#FAF4EC] p-4 flex flex-wrap items-center justify-between gap-3 text-xs text-[#AD5528]">
                    <p>
                      Your payment is confirmed. Retry missing records without paying again.
                    </p>
                    <button
                      type="button"
                      onClick={() => void handleRetryDownstreamSync()}
                      disabled={retryingSync}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-[#0A2A66] px-3.5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50"
                    >
                      {retryingSync ? <AstralinkBusyIcon /> : <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                      <span>{retryingSync ? 'Checking…' : 'Retry (no extra charge)'}</span>
                    </button>
                  </div>
                )}
              </div>

              {/* Next Step & Account Link */}
              <div className="pt-4 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#53647C]">
                  Track your publishing order, agreement reference, and invoice inside My Account.
                </p>
                <button
                  type="button"
                  onClick={() => onNavigate('account')}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-5 py-2.5 text-sm font-semibold text-white transition-colors cursor-pointer"
                >
                  <span>My Account</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              </div>
            </section>
          </div>
        ) : (
          /* DISTRACTION-FREE CHECKOUT WORKSPACE */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <section className="lg:col-span-7 min-w-0 rounded-xl bg-white border border-[#E2E6EC] p-4 sm:p-6 space-y-5">
              <header className="pb-5 border-b border-[#E2E6EC]">
                <p className="text-sm font-medium text-[#AD5528]">Sandbox — test payments only</p>
                <h1 className="mt-1.5 font-sans text-2xl sm:text-[28px] font-semibold text-[#0A2A66] leading-snug">
                  Payment
                </h1>
                <p className="mt-1.5 text-sm text-[#53647C] leading-relaxed">
                  Review your billing details. Payment is handled by Zoho Payments.
                </p>
              </header>

              {checkoutBanner && (
                <div
                  role="alert"
                  className={`rounded-xl p-4 text-xs flex items-start gap-2.5 ${
                    checkoutBanner.tone === 'error'
                      ? 'border border-[#B42318]/30 bg-[#FEF3F2] text-[#912018]'
                      : checkoutBanner.tone === 'warning'
                        ? 'border border-[#CE6C2F]/35 bg-[#FAF4EC] text-[#AD5528]'
                        : 'border border-[#0A2A66]/20 bg-[#F5F6F8] text-[#0A2A66]'
                  }`}
                >
                  {checkoutBanner.tone === 'info' ? (
                    <Clock className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="flex-1 space-y-1">
                    <p className="font-semibold">{checkoutBanner.title}</p>
                    <p className="leading-relaxed">{checkoutBanner.detail}</p>
                    {awaitingPaymentConfirmation && (
                      <button
                        type="button"
                        onClick={() => void handleRefreshOrderStatus()}
                        disabled={refreshingOrder}
                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-white border border-[#0A2A66]/25 px-3 py-1.5 text-xs font-semibold text-[#0A2A66] cursor-pointer"
                      >
                        {refreshingOrder ? <AstralinkBusyIcon /> : <RefreshCw className="w-3.5 h-3.5" aria-hidden="true" />}
                        <span>{refreshingOrder ? 'Checking…' : 'Check payment status'}</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {awaitingPaymentConfirmation && !checkoutBanner && <div role="status" className="rounded-xl border border-[#E2E6EC] p-4 text-sm"><p>Payment confirmation is pending. Do not pay again.</p><button type="button" disabled={refreshingOrder} onClick={()=>void handleRefreshOrderStatus()} className="mt-2 min-h-11 font-semibold text-[#0A2A66] underline">Check payment status</button></div>}

              {/* Server Gate Readiness Checklist */}
              <div className="rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-4 space-y-2.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <p className="font-semibold text-[#0A2A66]">Payment readiness</p>
                  {configError && (
                    <button
                      type="button"
                      onClick={() => void loadConfig()}
                      className="font-semibold text-[#AD5528] hover:underline cursor-pointer"
                    >
                      Retry check
                    </button>
                  )}
                </div>
                <ul className="space-y-1.5 text-[#53647C]">
                  <li className="flex items-center justify-between gap-2">
                    <span>Signed agreement</span>
                    <span
                      className={`font-semibold ${
                        isAgreementVerified ? 'text-[#166534]' : 'text-[#AD5528]'
                      }`}
                    >
                      {isAgreementVerified
                        ? 'Verified'
                        : 'Required before payment'}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Final pricing</span>
                    <span
                      className={`font-semibold ${
                        isCartAuthoritative ? 'text-[#166534]' : 'text-[#AD5528]'
                      }`}
                    >
                      {isCartAuthoritative
                        ? 'Confirmed'
                        : 'Unavailable'}
                    </span>
                  </li>
                  <li className="flex items-center justify-between gap-2">
                    <span>Test payment service</span>
                    <span
                      className={`font-semibold ${
                        isZohoSandboxReady ? 'text-[#166534]' : 'text-[#AD5528]'
                      }`}
                    >
                      {loadingConfig
                        ? 'Checking…'
                        : isZohoSandboxReady
                          ? 'Ready for testing'
                          : 'Unavailable'}
                    </span>
                  </li>
                </ul>
              </div>

              {/* Validated Billing Details (Session-Only Sensitive Fields) */}
              <div className="space-y-4">
                <h2 className="text-sm font-semibold text-[#0A2A66]">Billing details</h2>
                <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs rounded-xl border border-[#E2E6EC] p-4 bg-white">
                  <div>
                    <dt className="text-[#53647C]">Author name</dt>
                    <dd className="mt-0.5 font-semibold text-[#1D1D1F]">{draft.fullName}</dd>
                  </div>
                  <div>
                    <dt className="text-[#53647C]">Email</dt>
                    <dd className="mt-0.5 font-medium text-[#1D1D1F] break-all">{draft.email}</dd>
                  </div>
                  <div>
                    <dt className="text-[#53647C]">Mobile</dt>
                    <dd className="mt-0.5 font-numeric font-medium text-[#1D1D1F]">{draft.phone}</dd>
                  </div>
                  <div>
                    <dt className="text-[#53647C]">Book title</dt>
                    <dd className="mt-0.5 font-semibold text-[#1D1D1F]">{draft.bookTitle}</dd>
                  </div>
                </dl>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="sm:col-span-2">
                    <label
                      htmlFor="checkout-billing-address"
                      className="mb-1.5 block text-xs font-semibold text-[#1D1D1F]"
                    >
                      Billing address (optional, kept in memory only)
                    </label>
                    <textarea
                      id="checkout-billing-address"
                      rows={2}
                      value={ephemeralBilling.billingAddress}
                      onChange={(e) =>
                        onChangeBilling({
                          ...ephemeralBilling,
                          billingAddress: e.target.value,
                        })
                      }
                      placeholder="Street, City, State, PIN"
                      className="w-full rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] placeholder:text-[#53647C]/65 focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#CE6C2F]/35"
                    />
                  </div>
                </div>

                {billingError && (
                  <p role="alert" className="text-xs font-medium text-[#B42318]">
                    {billingError}
                  </p>
                )}
              </div>

              {/* Primary Authorized Payment Trigger (Fails Closed When Unconfigured) */}
              <div className="pt-4 border-t border-[#E2E6EC] space-y-3">
                <button
                  type="button"
                  onClick={() => void handleStartSandboxPayment()}
                  disabled={!canLaunchSandboxCheckout || checkoutBusy}
                  className="w-full min-h-12 inline-flex items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-6 py-3 text-sm font-semibold text-white transition-colors cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  {checkoutBusy ? <AstralinkBusyIcon /> : <Lock className="w-4 h-4 shrink-0" aria-hidden="true" />}
                  <span>
                    {checkoutBusy
                      ? 'Opening test payment…'
                      : canLaunchSandboxCheckout
                        ? `Test payment · ${formatInrAmount(intent.cart.total)}`
                        : awaitingPaymentConfirmation ? 'Awaiting payment confirmation' : 'Payment unavailable'}
                  </span>
                </button>
                <p className="text-[11.5px] text-[#53647C] text-center leading-relaxed">
                  Secured by Zoho Payments. Confirmation follows verified payment.
                </p>
              </div>
            </section>

            {/* Right Column: Final Authoritative Summary */}
            <aside className="lg:col-span-5 min-w-0 lg:sticky lg:top-24 space-y-4">
              <div className="rounded-xl bg-white border border-[#E2E6EC] p-5 space-y-4">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#AD5528]">
                    Order summary
                  </p>
                  <h2 className="mt-2 flex items-center gap-2 text-xl font-semibold text-[#0A2A66]"><PlanPackageIcon planId={draft.planId} size={32}/>
                    {activePlan?.name || intent.planName} Publishing Plan
                  </h2>
                  <p className="mt-0.5 text-xs text-[#53647C]">
                    {intent.bookTitle}
                  </p>
                </div>

                <dl className="pt-4 border-t border-[#E2E6EC] space-y-2 text-sm font-numeric tabular-nums">
                  <div className="flex justify-between text-[#53647C]">
                    <span>Plan price</span>
                    <span className="font-semibold text-[#1D1D1F]">
                      {formatInrAmount(intent.cart.subtotal)}
                    </span>
                  </div>
                  {intent.cart.discountTotal > 0 && (
                    <div className="flex justify-between text-[#AD5528]">
                      <span>Discount</span>
                      <span className="font-semibold">
                        −{formatInrAmount(intent.cart.discountTotal)}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between text-[#53647C]">
                    <span>{intent.cart.taxIsEstimate ? 'Estimated Tax / GST' : 'Tax / GST'}</span>
                    <span className="font-medium text-[#1D1D1F]">
                      {formatInrAmount(intent.cart.taxTotal)}
                    </span>
                  </div>
                  <div className="pt-3 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-2 font-semibold text-xl">
                    <span className="text-[#0A2A66]">
                      {intent.cart.authoritative ? 'Amount due' : 'Estimated total'}
                    </span>
                    <span className="text-[#0A2A66]">{formatInrAmount(intent.cart.total)}</span>
                  </div>
                </dl>

                <div className="pt-3 border-t border-[#E2E6EC] flex items-start gap-2.5 text-xs text-[#53647C]">
                  <ShieldCheck className="w-4 h-4 text-[#CE6C2F] shrink-0 mt-0.5" aria-hidden="true" />
                  <p className="leading-relaxed">
                    If payment is pending, check its status before trying again.
                  </p>
                </div>
              </div>
            </aside>
          </div>
        )}
      </main>
    </div>
  );
};
