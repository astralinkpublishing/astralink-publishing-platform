import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Calendar,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  RefreshCw,
} from 'lucide-react';
import { AstralIcon } from '../icons';
import { useAuth } from '../../context/AuthContext';
import type { PublishingPlan } from '../../data/publishingData';
import {
  isValidContactNumber,
  isValidEmail,
  normalizeSafePlanId,
} from '../../lib/publishOnboarding';
import {
  generateIdempotentSubmissionId,
  submitPublicForm,
} from '../../services/publicSubmissionService';

const WHATSAPP_URL = 'https://wa.me/917375070711';

export const PREFERRED_LANGUAGES = ['Hindi', 'English', 'Hinglish', 'Other'] as const;
export const PREFERRED_CALL_DAYS = ['Today', 'Tomorrow', 'This week'] as const;
export const PREFERRED_TIME_SLOTS = [
  'Morning (10 AM – 1 PM)',
  'Afternoon (1 PM – 4 PM)',
  'Evening (4 PM – 7 PM)',
  'Anytime (10 AM – 7 PM)',
] as const;
const SIMPLE_MANUSCRIPT_STAGES = [
  'Just an idea',
  'Writing in progress',
  'Ready to publish',
] as const;

const inputClass =
  'min-h-12 w-full rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-2.5 text-base sm:text-sm text-[#0A2A66] transition-colors placeholder:text-[#53647C]/65 focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#0A2A66]/15';
const inputErrorClass =
  'min-h-12 w-full rounded-xl border border-[#B42318] bg-white px-3.5 py-2.5 text-base sm:text-sm text-[#0A2A66] transition-colors placeholder:text-[#53647C]/65 focus:border-[#B42318] focus:outline-none focus:ring-2 focus:ring-[#B42318]/20';

const pillClass = (active: boolean) =>
  `inline-flex min-h-11 items-center justify-center rounded-xl border px-3.5 py-2 text-sm font-medium transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] ${
    active
      ? 'border-[#0A2A66] bg-[#0A2A66] text-white'
      : 'border-[#E2EAF5] bg-[#F5F8FC] text-[#53647C] hover:border-[#0A2A66]/40 hover:bg-white hover:text-[#0A2A66]'
  }`;

export interface FreeEnquiryFlowProps {
  plans: PublishingPlan[];
  selectedPlanId: string;
  onChangeSelectedPlanId: (planId: string) => void;
  onSwitchToPurchase: (planId?: string) => void;
  onBack?: () => void;
  embedded?: boolean;
}

export const FreeEnquiryFlow: React.FC<FreeEnquiryFlowProps> = ({
  plans,
  selectedPlanId,
  onChangeSelectedPlanId,
  onSwitchToPurchase,
  onBack,
  embedded = false,
}) => {
  const { user, userProfile } = useAuth();
  const confirmationHeadingRef = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  const pendingSubmissionIdRef = useRef<string | null>(null);
  const lastSubmittedFingerprintRef = useRef<string | null>(null);
  const prefilledRef = useRef(false);

  const normalizedPlanId = normalizeSafePlanId(selectedPlanId, plans, true);
  const activePlan = plans.find((plan) => plan.id === normalizedPlanId);

  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState('');
  const [preferredCallDay, setPreferredCallDay] = useState<string>('Today');
  const [preferredTimeSlot, setPreferredTimeSlot] = useState<string>('');

  // Optional details revealed progressively
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [email, setEmail] = useState('');
  const [manuscriptStatus, setManuscriptStatus] = useState('');
  const [message, setMessage] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [submittedRefId, setSubmittedRefId] = useState<string | null>(null);
  const [submittedSlot, setSubmittedSlot] = useState<string>('');
  const [partialDeliveryNotice, setPartialDeliveryNotice] = useState<string | null>(null);

  useEffect(() => {
    if (prefilledRef.current || (!user && !userProfile)) return;
    const nextName = (userProfile?.displayName || user?.displayName || '').trim();
    const nextPhone = (userProfile?.phone || userProfile?.whatsapp || '').trim();
    const nextEmail = (userProfile?.email || user?.email || '').trim();
    if (nextName) setFullName((prev) => prev || nextName);
    if (nextPhone) setPhone((prev) => prev || nextPhone);
    if (nextEmail && !nextEmail.endsWith('@phone.astralink.in')) {
      setEmail((prev) => prev || nextEmail);
    }
    if (nextName || nextPhone || nextEmail) {
      prefilledRef.current = true;
    }
  }, [user, userProfile]);

  useEffect(() => {
    if (submittedRefId) {
      confirmationHeadingRef.current?.focus();
    }
  }, [submittedRefId]);

  const clearFieldError = (key: string) => {
    setFieldErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setDuplicateNotice(null);
  };

  const handleSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busyRef.current || submitting) return;

    const trimmedName = fullName.trim();
    const trimmedPhone = phone.trim();
    const trimmedEmail = email.trim();
    const errors: Record<string, string> = {};

    if (trimmedName.length < 2) {
      errors.fullName = 'Please enter your full name.';
    }
    if (!isValidContactNumber(trimmedPhone)) {
      errors.phone = 'Enter a valid mobile or WhatsApp number.';
    }
    if (!preferredLanguage) {
      errors.preferredLanguage = 'Please choose your preferred language.';
    }
    if (!preferredTimeSlot) {
      errors.preferredTimeSlot = 'Please pick a convenient time slot for the call.';
    }
    if (trimmedEmail && !isValidEmail(trimmedEmail)) {
      errors.email = 'Enter a valid email address or leave this blank.';
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      setSubmitError('Please review the highlighted fields before booking your call.');
      return;
    }

    const callWindow = `${preferredCallDay} · ${preferredTimeSlot} IST`;
    const fingerprint = [
      trimmedName.toLowerCase().replace(/\s+/g, ' '),
      trimmedPhone.replace(/\D/g, ''),
      preferredCallDay,
      preferredTimeSlot,
    ].join('|');

    if (lastSubmittedFingerprintRef.current === fingerprint) {
      setDuplicateNotice(
        'We have already received a callback request for this time slot. Pick a different slot or message us on WhatsApp.',
      );
      return;
    }

    busyRef.current = true;
    setSubmitting(true);
    setFieldErrors({});
    setSubmitError(null);
    setDuplicateNotice(null);
    setPartialDeliveryNotice(null);

    pendingSubmissionIdRef.current ??= generateIdempotentSubmissionId('APP');
    const appId = pendingSubmissionIdRef.current;

    const firestorePayload: Record<string, unknown> = {
      applicationId: appId,
      type: 'Consultation Booking',
      name: trimmedName,
      phone: trimmedPhone,
      whatsapp: trimmedPhone,
      email: trimmedEmail || 'Not provided',
      preferredLanguage,
      preferredCallDay,
      preferredTimeSlot,
      preferredCallWindow: callWindow,
      manuscriptStatus: manuscriptStatus || 'Not specified',
      selectedPlan: activePlan
        ? `${activePlan.name} (${activePlan.price})`
        : 'Not sure yet',
      message: (message.trim() || 'Requested a callback via Publish With Us').slice(0, 5000),
      status: 'New Consultation',
      source: 'publish-with-us',
      timestamp: new Date().toISOString(),
    };

    const crmPayload = {
      submissionId: appId,
      name: trimmedName,
      phone: trimmedPhone,
      email: trimmedEmail,
      preferredLanguage,
      preferredCallDay,
      preferredTimeSlot,
      manuscriptStatus,
      selectedPlan: activePlan ? `${activePlan.name} (${activePlan.price})` : '',
      message: message.trim(),
    };

    try {
      const [publicOutcome, crmOutcome] = await Promise.allSettled([
        submitPublicForm({
          submissionId: appId,
          emailSubject: `Consultation Request (${appId}) · ${preferredCallDay} ${preferredTimeSlot} - ${trimmedName}`,
          fromName: 'Astralink Publishing Desk',
          replyTo: trimmedEmail || undefined,
          firestorePayload,
        }),
        fetch('/api/public/consultations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(crmPayload),
        }),
      ]);

      const publicResult = publicOutcome.status === 'fulfilled' ? publicOutcome.value : null;
      const crmSaved = crmOutcome.status === 'fulfilled' && crmOutcome.value.ok;

      if (!publicResult?.ok && !crmSaved) {
        let errorMessage =
          publicResult?.errorMessage ||
          'We could not confirm your callback request right now. Your details are still here — please try again.';
        if (crmOutcome.status === 'fulfilled' && crmOutcome.value.status === 429) {
          const errBody = (await crmOutcome.value.json().catch(() => null)) as {
            error?: string;
          } | null;
          if (errBody?.error) errorMessage = errBody.error;
        }
        setSubmitError(errorMessage);
        return;
      }

      if (publicResult?.ok && publicResult.partialWarning) {
        setPartialDeliveryNotice(publicResult.partialWarning);
      }

      lastSubmittedFingerprintRef.current = fingerprint;
      pendingSubmissionIdRef.current = null;
      setSubmittedSlot(callWindow);
      setSubmittedRefId(appId);
    } catch {
      setSubmitError(
        'We could not confirm your callback request right now. Your details are still here — please try again.',
      );
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  };

  const resetForAnotherBooking = () => {
    setPreferredTimeSlot('');
    setManuscriptStatus('');
    setMessage('');
    setFieldErrors({});
    setSubmitError(null);
    setDuplicateNotice(null);
    setPartialDeliveryNotice(null);
    setSubmittedSlot('');
    setSubmittedRefId(null);
  };

  if (submittedRefId) {
    return (
      <div
        className={`${embedded ? '' : 'mx-auto max-w-[680px] '}rounded-2xl border border-[#E2E6EC] bg-white p-6 sm:p-8 shadow-[0_18px_48px_-34px_rgba(20,24,36,0.16)]`}
      >
        <div className="flex items-start gap-3.5">
          <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-[#0A2A66]" aria-hidden="true" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#AD5528]">
              Callback Requested
            </p>
            <h2
              ref={confirmationHeadingRef}
              tabIndex={-1}
              className="mt-1 font-serif text-xl sm:text-2xl font-semibold leading-tight text-[#0A2A66] focus:outline-none"
            >
              Your consultation is booked
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-[#53647C]">
              Thank you, <strong className="text-[#0A2A66]">{fullName.trim()}</strong>. Our
              editorial team will reach you on{' '}
              <span className="font-numeric tabular-nums text-[#0A2A66]">{phone.trim()}</span>{' '}
              during your preferred slot.
            </p>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 sm:grid-cols-3 gap-4 rounded-xl border border-[#E2E6EC] bg-[#F5F8FC] p-4 text-sm">
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#53647C]">
              Reference ID
            </dt>
            <dd className="mt-1 font-numeric tabular-nums font-semibold text-[#0A2A66]">
              {submittedRefId}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#53647C]">
              Preferred Slot
            </dt>
            <dd className="mt-1 font-medium text-[#0A2A66]">{submittedSlot}</dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#53647C]">
              Language
            </dt>
            <dd className="mt-1 font-medium text-[#0A2A66]">{preferredLanguage}</dd>
          </div>
        </dl>

        {partialDeliveryNotice && (
          <p className="mt-4 rounded-xl border border-[#E2E6EC] bg-[#F5F8FC] p-3.5 text-xs text-[#53647C]">
            {partialDeliveryNotice}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <a
            href={`${WHATSAPP_URL}?text=${encodeURIComponent(
              `Hello Astralink Publishing! I booked a consultation (${submittedRefId}) for ${submittedSlot} in ${preferredLanguage}.`,
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-5 py-2.5 text-sm font-semibold text-white transition-colors"
          >
            <AstralIcon name="whatsapp" size={18} />
            <span>Continue on WhatsApp</span>
          </a>

          <button
            type="button"
            onClick={() => onSwitchToPurchase(activePlan?.id)}
            className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#E2E6EC] bg-white hover:border-[#0A2A66]/40 px-4 py-2.5 text-sm font-semibold text-[#0A2A66] transition-colors cursor-pointer"
          >
            <span>Explore publishing plans</span>
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={resetForAnotherBooking}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-3 py-2.5 text-sm font-medium text-[#53647C] hover:text-[#0A2A66] cursor-pointer"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
            <span>Book another slot</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={embedded ? '' : 'mx-auto max-w-[680px]'}>
      {onBack && !embedded && (
        <button
          type="button"
          onClick={onBack}
          className="mb-5 inline-flex min-h-11 items-center gap-1.5 rounded-xl px-1 text-sm font-medium text-[#53647C] transition-colors hover:text-[#0A2A66] cursor-pointer"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to publishing options</span>
        </button>
      )}

      <form
        onSubmit={handleSubmit}
        noValidate
        className={`rounded-2xl border border-[#E2E6EC] bg-white ${embedded ? 'p-5 sm:p-7' : 'p-6 sm:p-9'} shadow-[0_18px_48px_-34px_rgba(20,24,36,0.16)]`}
      >
        <header className="border-b border-[#E2E6EC] pb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#AD5528]">
            {embedded ? 'Free Callback · No Account Required' : 'Free Consultation · No Account Required'}
          </p>
          {embedded ? (
            <h2 className="mt-1.5 font-serif text-xl sm:text-2xl font-semibold leading-[1.18] tracking-[-0.015em] text-[#0A2A66]">
              Book a free callback
            </h2>
          ) : (
            <h1 className="mt-2 font-serif text-2xl sm:text-3xl font-semibold leading-[1.15] tracking-[-0.02em] text-[#0A2A66]">
              Book your consultation call
            </h1>
          )}
          <p className="mt-1.5 text-sm leading-relaxed text-[#53647C]">
            {embedded
              ? 'Pick a convenient time slot — no account required.'
              : 'Share your contact details and preferred time slot. Our Jaipur editorial desk will call you on time.'}
          </p>
        </header>

        {(submitError || duplicateNotice) && (
          <div
            role="alert"
            className="mt-6 flex items-start gap-3 rounded-xl border border-[#B42318]/25 bg-[#FEF3F2] p-4 text-sm text-[#912018]"
          >
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <p>{submitError || duplicateNotice}</p>
          </div>
        )}

        <div className="mt-6 space-y-6">
          {/* Name & Mobile */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor="consult-full-name" className="mb-1.5 block text-sm font-medium text-[#0A2A66]">
                Full name <span className="text-[#AD5528]" aria-hidden="true">*</span>
              </label>
              <input
                id="consult-full-name"
                name="fullName"
                type="text"
                autoComplete="name"
                required
                value={fullName}
                onChange={(e) => {
                  setFullName(e.target.value);
                  clearFieldError('fullName');
                }}
                aria-invalid={Boolean(fieldErrors.fullName)}
                aria-describedby={fieldErrors.fullName ? 'consult-full-name-error' : undefined}
                placeholder="Your full name"
                className={fieldErrors.fullName ? inputErrorClass : inputClass}
              />
              {fieldErrors.fullName && (
                <p id="consult-full-name-error" className="mt-1.5 text-xs text-[#B42318]">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>

            <div>
              <label htmlFor="consult-phone" className="mb-1.5 block text-sm font-medium text-[#0A2A66]">
                Mobile / WhatsApp number <span className="text-[#AD5528]" aria-hidden="true">*</span>
              </label>
              <input
                id="consult-phone"
                name="phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  clearFieldError('phone');
                }}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? 'consult-phone-error' : undefined}
                placeholder="+91 98765 43210"
                className={fieldErrors.phone ? inputErrorClass : inputClass}
              />
              {fieldErrors.phone && (
                <p id="consult-phone-error" className="mt-1.5 text-xs text-[#B42318]">
                  {fieldErrors.phone}
                </p>
              )}
            </div>
          </div>

          {/* Preferred Language */}
          <fieldset>
            <legend className="mb-2 block text-sm font-medium text-[#0A2A66]">
              Preferred language <span className="text-[#AD5528]" aria-hidden="true">*</span>
            </legend>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {PREFERRED_LANGUAGES.map((lang) => (
                <button
                  key={lang}
                  type="button"
                  aria-pressed={preferredLanguage === lang}
                  onClick={() => {
                    setPreferredLanguage(lang);
                    clearFieldError('preferredLanguage');
                  }}
                  className={pillClass(preferredLanguage === lang)}
                >
                  {lang}
                </button>
              ))}
            </div>
            {fieldErrors.preferredLanguage && (
              <p className="mt-1.5 text-xs text-[#B42318]">{fieldErrors.preferredLanguage}</p>
            )}
          </fieldset>

          {/* Preferred Call Time Slot */}
          <fieldset className="space-y-3">
            <legend className="flex items-center gap-1.5 text-sm font-medium text-[#0A2A66]">
              <Clock className="h-4 w-4 text-[#AD5528]" aria-hidden="true" />
              <span>
                Preferred call time slot (IST){' '}
                <span className="text-[#AD5528]" aria-hidden="true">*</span>
              </span>
            </legend>

            <div className="flex flex-wrap items-center gap-2">
              <span className="mr-1 inline-flex items-center gap-1 text-xs font-medium text-[#53647C]">
                <Calendar className="h-3.5 w-3.5" aria-hidden="true" />
                Day:
              </span>
              {PREFERRED_CALL_DAYS.map((day) => (
                <button
                  key={day}
                  type="button"
                  aria-pressed={preferredCallDay === day}
                  onClick={() => {
                    setPreferredCallDay(day);
                    setDuplicateNotice(null);
                  }}
                  className={`inline-flex min-h-11 items-center rounded-full border px-4 text-xs font-medium transition-colors cursor-pointer ${
                    preferredCallDay === day
                      ? 'border-[#0A2A66] bg-[#E2EAF5] text-[#0A2A66] font-semibold'
                      : 'border-[#E2E6EC] bg-white text-[#53647C] hover:border-[#0A2A66]/40 hover:text-[#0A2A66]'
                  }`}
                >
                  {day}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {PREFERRED_TIME_SLOTS.map((slot) => (
                <button
                  key={slot}
                  type="button"
                  aria-pressed={preferredTimeSlot === slot}
                  onClick={() => {
                    setPreferredTimeSlot(slot);
                    clearFieldError('preferredTimeSlot');
                  }}
                  className={pillClass(preferredTimeSlot === slot)}
                >
                  {slot}
                </button>
              ))}
            </div>
            {fieldErrors.preferredTimeSlot && (
              <p className="mt-1 text-xs text-[#B42318]">{fieldErrors.preferredTimeSlot}</p>
            )}
          </fieldset>

          {/* Progressive Optional Details */}
          <div className="border-t border-[#E2E6EC] pt-4">
            <button
              type="button"
              aria-expanded={showOptionalDetails}
              aria-controls="consult-optional-details"
              onClick={() => setShowOptionalDetails((prev) => !prev)}
              className="inline-flex min-h-11 items-center gap-1.5 text-xs font-semibold text-[#0A2A66] transition-colors hover:text-[#AD5528] cursor-pointer"
            >
              <span>
                {showOptionalDetails
                  ? 'Hide optional details'
                  : embedded
                    ? 'Add email or note (optional)'
                    : 'Add optional details — email, manuscript stage, or a question'}
              </span>
              {showOptionalDetails ? (
                <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>

            {showOptionalDetails && (
              <div id="consult-optional-details" className="mt-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="consult-email" className="mb-1.5 block text-sm font-medium text-[#0A2A66]">
                      Email address <span className="font-normal text-[#53647C]">(optional)</span>
                    </label>
                    <input
                      id="consult-email"
                      name="email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => {
                        setEmail(e.target.value);
                        clearFieldError('email');
                      }}
                      aria-invalid={Boolean(fieldErrors.email)}
                      placeholder="you@example.com"
                      className={fieldErrors.email ? inputErrorClass : inputClass}
                    />
                    {fieldErrors.email && (
                      <p className="mt-1.5 text-xs text-[#B42318]">{fieldErrors.email}</p>
                    )}
                  </div>

                  <div>
                    <label htmlFor="consult-plan" className="mb-1.5 block text-sm font-medium text-[#0A2A66]">
                      Plan interest <span className="font-normal text-[#53647C]">(optional)</span>
                    </label>
                    <select
                      id="consult-plan"
                      value={normalizedPlanId}
                      onChange={(e) => onChangeSelectedPlanId(e.target.value)}
                      className={inputClass}
                    >
                      <option value="unsure">Not sure yet — help me choose</option>
                      {plans.map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name} — {plan.price}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <fieldset>
                  <legend className="mb-2 block text-sm font-medium text-[#0A2A66]">
                    Manuscript stage <span className="font-normal text-[#53647C]">(optional)</span>
                  </legend>
                  <div className="flex flex-wrap gap-2">
                    {SIMPLE_MANUSCRIPT_STAGES.map((stage) => (
                      <button
                        key={stage}
                        type="button"
                        aria-pressed={manuscriptStatus === stage}
                        onClick={() =>
                          setManuscriptStatus((prev) => (prev === stage ? '' : stage))
                        }
                        className={pillClass(manuscriptStatus === stage)}
                      >
                        {stage}
                      </button>
                    ))}
                  </div>
                </fieldset>

                <div>
                  <label htmlFor="consult-message" className="mb-1.5 block text-sm font-medium text-[#0A2A66]">
                    Short question or book title{' '}
                    <span className="font-normal text-[#53647C]">(optional)</span>
                  </label>
                  <textarea
                    id="consult-message"
                    rows={3}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share your working title or anything you would like to discuss."
                    className={inputClass}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Primary Action + WhatsApp alternative */}
        <div className="mt-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-t border-[#E2E6EC] pt-5">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-12 w-full sm:w-auto items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-7 py-3 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
          >
            <span>{submitting ? 'Booking callback…' : 'Request a Callback'}</span>
            <ArrowRight className="h-4 w-4 shrink-0" aria-hidden="true" />
          </button>

          {!embedded && (
            <p className="text-center sm:text-right text-xs text-[#53647C]">
              Prefer messaging?{' '}
              <a
                href={`${WHATSAPP_URL}?text=${encodeURIComponent(
                  'Hello Astralink Publishing! I would like to ask about publishing my book.',
                )}`}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1 font-semibold text-[#0A2A66] underline underline-offset-4 hover:text-[#AD5528]"
              >
                Chat on WhatsApp
              </a>
            </p>
          )}
        </div>
      </form>
    </div>
  );
};
