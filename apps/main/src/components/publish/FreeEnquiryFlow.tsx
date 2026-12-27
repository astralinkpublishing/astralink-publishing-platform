import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  Send,
} from 'lucide-react';
import { AstralIcon } from '../icons';
import type { PublishingPlan } from '../../data/publishingData';
import {
  BOOK_GENRES,
  MANUSCRIPT_STAGES,
  PUBLISH_TIMELINES,
  computeEnquiryFingerprint,
  normalizeSafePlanId,
  validateAuthorAndBriefFields,
} from '../../lib/publishOnboarding';
import {
  generateIdempotentSubmissionId,
  submitPublicForm,
} from '../../services/publicSubmissionService';

const WHATSAPP_URL = 'https://wa.me/917375070711';

const inputClass =
  'min-h-11 w-full rounded-xl border border-[#E2E6EC] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] transition-colors placeholder:text-[#53647C]/65 focus:border-[#0A2A66] focus:outline-none focus:ring-2 focus:ring-[#CE6C2F]/35';
const inputErrorClass =
  'min-h-11 w-full rounded-xl border border-[#B42318] bg-white px-3.5 py-2.5 text-sm text-[#1D1D1F] transition-colors placeholder:text-[#53647C]/65 focus:border-[#B42318] focus:outline-none focus:ring-2 focus:ring-[#B42318]/25';

export interface FreeEnquiryFlowProps {
  plans: PublishingPlan[];
  selectedPlanId: string;
  onChangeSelectedPlanId: (planId: string) => void;
  onSwitchToPurchase: (planId?: string) => void;
}

export const FreeEnquiryFlow: React.FC<FreeEnquiryFlowProps> = ({
  plans,
  selectedPlanId,
  onChangeSelectedPlanId,
  onSwitchToPurchase,
}) => {
  const confirmationHeadingRef = useRef<HTMLHeadingElement>(null);
  const busyRef = useRef(false);
  const pendingSubmissionIdRef = useRef<string | null>(null);
  const lastSubmittedFingerprintRef = useRef<string | null>(null);

  const normalizedPlanId = normalizeSafePlanId(selectedPlanId, plans, true);
  const activePlan = plans.find((plan) => plan.id === normalizedPlanId);

  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [whatsapp, setWhatsApp] = useState('');
  const [useMobileForWhatsApp, setUseMobileForWhatsApp] = useState(true);
  const [bookTitle, setBookTitle] = useState('');
  const [manuscriptStatus, setManuscriptStatus] = useState('');

  // Optional details revealed progressively
  const [showOptionalDetails, setShowOptionalDetails] = useState(false);
  const [penName, setPenName] = useState('');
  const [language, setLanguage] = useState('');
  const [genre, setGenre] = useState('');
  const [wordCount, setWordCount] = useState('');
  const [publishTimeline, setPublishTimeline] = useState('');
  const [manuscriptNote, setManuscriptNote] = useState('');

  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [duplicateNotice, setDuplicateNotice] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [submittedAppId, setSubmittedAppId] = useState<string | null>(null);
  const [partialDeliveryNotice, setPartialDeliveryNotice] = useState<string | null>(null);

  useEffect(() => {
    if (submittedAppId) {
      confirmationHeadingRef.current?.focus();
    }
  }, [submittedAppId]);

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

    const validation = validateAuthorAndBriefFields({
      fullName,
      email,
      phone,
      whatsapp,
      useMobileForWhatsApp,
      bookTitle,
      manuscriptStatus,
    });

    if (!validation.valid) {
      setFieldErrors(validation.errors);
      setSubmitError('Please review the highlighted fields before sending your enquiry.');
      return;
    }

    const fingerprint = computeEnquiryFingerprint({
      fullName,
      email,
      phone,
      bookTitle,
      selectedPlanId: normalizedPlanId,
      manuscriptStatus,
    });

    if (lastSubmittedFingerprintRef.current === fingerprint) {
      setDuplicateNotice(
        'This exact enquiry has already been submitted. Change your book details to send a new enquiry, or message our team on WhatsApp.',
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
    const phoneNumber = phone.trim();
    const whatsappNumber = useMobileForWhatsApp ? phoneNumber : whatsapp.trim();
    const trimmedName = fullName.trim();
    const trimmedTitle = bookTitle.trim();
    const trimmedEmail = email.trim();

    const firestorePayload: Record<string, unknown> = {
      applicationId: appId,
      type: 'Book Publishing Application',
      name: trimmedName,
      penName: penName.trim() || 'Not specified',
      phone: phoneNumber,
      whatsapp: whatsappNumber,
      email: trimmedEmail,
      bookTitle: trimmedTitle,
      language: language.trim() || 'Not specified',
      genre: genre || 'Not specified',
      readiness: manuscriptStatus,
      manuscriptStatus,
      selectedPlan: activePlan
        ? `${activePlan.name} Plan (${activePlan.price})`
        : 'Not Sure — Need Advice',
      wordCount: wordCount.trim() || 'Not specified',
      publishTimeline: publishTimeline || 'Not specified',
      message: (manuscriptNote.trim() || 'Submitted via Publish With Us Free Enquiry').slice(
        0,
        5000,
      ),
      status: 'New Application',
      source: 'publish-with-us',
      timestamp: new Date().toISOString(),
    };

    try {
      const result = await submitPublicForm({
        submissionId: appId,
        emailSubject: `New Publishing Application (${appId}) - ${trimmedTitle} by ${trimmedName}`,
        fromName: 'Astralink Publishing Desk',
        replyTo: trimmedEmail,
        firestorePayload,
      });

      if (!result.ok) {
        setSubmitError(
          result.errorMessage ||
            'We could not send your enquiry right now. Your details are still here — please try again.',
        );
        return;
      }

      if (result.partialWarning) {
        setPartialDeliveryNotice(result.partialWarning);
      }

      lastSubmittedFingerprintRef.current = fingerprint;
      pendingSubmissionIdRef.current = null;
      setSubmittedAppId(appId);
    } catch {
      setSubmitError(
        'We could not send your enquiry right now. Your details are still here — please try again.',
      );
    } finally {
      busyRef.current = false;
      setSubmitting(false);
    }
  };

  const resetForAnotherEnquiry = () => {
    setBookTitle('');
    setManuscriptStatus('');
    setPenName('');
    setLanguage('');
    setGenre('');
    setWordCount('');
    setPublishTimeline('');
    setManuscriptNote('');
    setFieldErrors({});
    setSubmitError(null);
    setDuplicateNotice(null);
    setPartialDeliveryNotice(null);
    setSubmittedAppId(null);
  };

  if (submittedAppId) {
    return (
      <div className="rounded-2xl bg-white border border-[#E2E6EC] p-6 sm:p-10 max-w-2xl mx-auto">
        <div className="flex items-start gap-3.5">
          <CheckCircle2 className="w-6 h-6 text-[#0A2A66] shrink-0 mt-0.5" aria-hidden="true" />
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#AD5528]">
              Enquiry Received
            </p>
            <h2
              ref={confirmationHeadingRef}
              tabIndex={-1}
              className="mt-1 font-serif text-2xl sm:text-[28px] font-bold text-[#0A2A66] leading-snug focus:outline-none"
            >
              We have received your publishing enquiry
            </h2>
            <p className="mt-2 text-sm text-[#53647C] leading-relaxed">
              Thank you, <strong className="text-[#1D1D1F]">{fullName.trim()}</strong>. Our
              publishing team will review your notes for{' '}
              <strong className="text-[#1D1D1F]">“{bookTitle.trim()}”</strong> and reach out on{' '}
              <span className="font-numeric tabular-nums text-[#1D1D1F]">{phone.trim()}</span> or{' '}
              <span className="text-[#1D1D1F]">{email.trim()}</span>.
            </p>
          </div>
        </div>

        <dl className="mt-6 grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl bg-[#F5F6F8] border border-[#E2E6EC] p-4 text-sm">
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#53647C]">
              Enquiry Reference
            </dt>
            <dd className="mt-1 font-numeric tabular-nums font-bold text-[#0A2A66]">
              {submittedAppId}
            </dd>
          </div>
          <div>
            <dt className="text-[11px] font-semibold uppercase tracking-[0.12em] text-[#53647C]">
              Plan Interest
            </dt>
            <dd className="mt-1 font-semibold text-[#1D1D1F]">
              {activePlan ? `${activePlan.name} (${activePlan.price} + GST)` : 'Need team advice'}
            </dd>
          </div>
        </dl>

        {partialDeliveryNotice && (
          <p className="mt-4 rounded-xl border border-[#E2E6EC] bg-[#F5F6F8] p-3.5 text-xs text-[#53647C]">
            {partialDeliveryNotice}
          </p>
        )}

        <div className="mt-6 flex flex-wrap items-center gap-3">
          <a
            href={`${WHATSAPP_URL}?text=${encodeURIComponent(
              `Hello Astralink Publishing! I just submitted a free enquiry (${submittedAppId}) for my book "${bookTitle.trim()}".`,
            )}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-5 py-2.5 text-sm font-semibold text-white transition-colors duration-150"
          >
            <AstralIcon name="whatsapp" size={18} />
            <span>Continue on WhatsApp</span>
          </a>

          {activePlan && (
            <button
              type="button"
              onClick={() => onSwitchToPurchase(activePlan.id)}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#E2E6EC] bg-white hover:border-[#0A2A66]/40 px-4 py-2.5 text-sm font-semibold text-[#0A2A66] transition-colors duration-150 cursor-pointer"
            >
              <span>Start {activePlan.name} onboarding</span>
              <ArrowRight className="w-4 h-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={resetForAnotherEnquiry}
            className="inline-flex min-h-11 items-center gap-1.5 rounded-xl px-4 py-2.5 text-sm font-medium text-[#53647C] hover:text-[#0A2A66] cursor-pointer"
          >
            <RefreshCw className="w-4 h-4" aria-hidden="true" />
            <span>Submit another book</span>
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSubmit}
        noValidate
        className="lg:col-span-8 rounded-2xl bg-white border border-[#E2E6EC] p-6 sm:p-8"
      >
        <header className="pb-6 border-b border-[#E2E6EC]">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#AD5528]">
            Free Consultation · No Account Required
          </p>
          <h2 className="mt-1.5 font-serif text-2xl sm:text-[28px] font-bold text-[#0A2A66] leading-snug">
            Tell us about your book
          </h2>
          <p className="mt-1.5 text-sm text-[#53647C] leading-relaxed">
            No payment or login is needed. Share a few essentials and our editorial desk will reply
            with a clear recommendation.
          </p>
        </header>

        {(submitError || duplicateNotice) && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-[#B42318]/30 bg-[#FEF3F2] p-4 flex items-start gap-3 text-sm text-[#912018]"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" aria-hidden="true" />
            <p>{submitError || duplicateNotice}</p>
          </div>
        )}

        <div className="mt-6 space-y-5">
          {/* Plan Interest */}
          <div>
            <label
              htmlFor="enquiry-plan"
              className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
            >
              Which plan are you interested in?
            </label>
            <select
              id="enquiry-plan"
              value={normalizedPlanId}
              onChange={(e) => {
                onChangeSelectedPlanId(e.target.value);
                setDuplicateNotice(null);
              }}
              className={inputClass}
            >
              <option value="unsure">Not sure yet — help me choose</option>
              {plans.map((plan) => (
                <option key={plan.id} value={plan.id}>
                  {plan.name} — {plan.price} + GST ({plan.comparison.format})
                </option>
              ))}
            </select>
          </div>

          {/* Author Contact Basics */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="enquiry-full-name"
                className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
              >
                Full name <span className="text-[#AD5528]">*</span>
              </label>
              <input
                id="enquiry-full-name"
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
                aria-describedby={fieldErrors.fullName ? 'enquiry-full-name-error' : undefined}
                placeholder="Your full name"
                className={fieldErrors.fullName ? inputErrorClass : inputClass}
              />
              {fieldErrors.fullName && (
                <p id="enquiry-full-name-error" className="mt-1 text-xs text-[#B42318]">
                  {fieldErrors.fullName}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="enquiry-email"
                className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
              >
                Email address <span className="text-[#AD5528]">*</span>
              </label>
              <input
                id="enquiry-email"
                name="email"
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => {
                  setEmail(e.target.value);
                  clearFieldError('email');
                }}
                aria-invalid={Boolean(fieldErrors.email)}
                aria-describedby={fieldErrors.email ? 'enquiry-email-error' : undefined}
                placeholder="you@example.com"
                className={fieldErrors.email ? inputErrorClass : inputClass}
              />
              {fieldErrors.email && (
                <p id="enquiry-email-error" className="mt-1 text-xs text-[#B42318]">
                  {fieldErrors.email}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="enquiry-phone"
                className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
              >
                Mobile number <span className="text-[#AD5528]">*</span>
              </label>
              <input
                id="enquiry-phone"
                name="phone"
                type="tel"
                autoComplete="tel"
                required
                value={phone}
                onChange={(e) => {
                  setPhone(e.target.value);
                  clearFieldError('phone');
                }}
                aria-invalid={Boolean(fieldErrors.phone)}
                aria-describedby={fieldErrors.phone ? 'enquiry-phone-error' : undefined}
                placeholder="+91 98765 43210"
                className={fieldErrors.phone ? inputErrorClass : inputClass}
              />
              {fieldErrors.phone && (
                <p id="enquiry-phone-error" className="mt-1 text-xs text-[#B42318]">
                  {fieldErrors.phone}
                </p>
              )}
            </div>

            <div className="flex flex-col justify-end">
              <label className="inline-flex items-center gap-2.5 min-h-11 text-sm text-[#1D1D1F] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={useMobileForWhatsApp}
                  onChange={(e) => {
                    setUseMobileForWhatsApp(e.target.checked);
                    clearFieldError('whatsapp');
                  }}
                  className="size-4 rounded border-[#E2E6EC] accent-[#0A2A66]"
                />
                <span>Use the same number for WhatsApp</span>
              </label>
            </div>
          </div>

          {!useMobileForWhatsApp && (
            <div>
              <label
                htmlFor="enquiry-whatsapp"
                className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
              >
                WhatsApp number <span className="text-[#AD5528]">*</span>
              </label>
              <input
                id="enquiry-whatsapp"
                name="whatsapp"
                type="tel"
                value={whatsapp}
                onChange={(e) => {
                  setWhatsApp(e.target.value);
                  clearFieldError('whatsapp');
                }}
                aria-invalid={Boolean(fieldErrors.whatsapp)}
                aria-describedby={fieldErrors.whatsapp ? 'enquiry-whatsapp-error' : undefined}
                placeholder="+91 98765 43210"
                className={fieldErrors.whatsapp ? inputErrorClass : inputClass}
              />
              {fieldErrors.whatsapp && (
                <p id="enquiry-whatsapp-error" className="mt-1 text-xs text-[#B42318]">
                  {fieldErrors.whatsapp}
                </p>
              )}
            </div>
          )}

          {/* Book Basics */}
          <div className="pt-4 border-t border-[#E2E6EC] grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label
                htmlFor="enquiry-book-title"
                className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
              >
                Working book title <span className="text-[#AD5528]">*</span>
              </label>
              <input
                id="enquiry-book-title"
                name="bookTitle"
                type="text"
                required
                value={bookTitle}
                onChange={(e) => {
                  setBookTitle(e.target.value);
                  clearFieldError('bookTitle');
                }}
                aria-invalid={Boolean(fieldErrors.bookTitle)}
                aria-describedby={fieldErrors.bookTitle ? 'enquiry-book-title-error' : undefined}
                placeholder="e.g. Echoes of Dawn"
                className={fieldErrors.bookTitle ? inputErrorClass : inputClass}
              />
              {fieldErrors.bookTitle && (
                <p id="enquiry-book-title-error" className="mt-1 text-xs text-[#B42318]">
                  {fieldErrors.bookTitle}
                </p>
              )}
            </div>

            <div>
              <label
                htmlFor="enquiry-stage"
                className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
              >
                Manuscript stage <span className="text-[#AD5528]">*</span>
              </label>
              <select
                id="enquiry-stage"
                name="manuscriptStatus"
                required
                value={manuscriptStatus}
                onChange={(e) => {
                  setManuscriptStatus(e.target.value);
                  clearFieldError('manuscriptStatus');
                }}
                aria-invalid={Boolean(fieldErrors.manuscriptStatus)}
                aria-describedby={fieldErrors.manuscriptStatus ? 'enquiry-stage-error' : undefined}
                className={fieldErrors.manuscriptStatus ? inputErrorClass : inputClass}
              >
                <option value="">Select current stage</option>
                {MANUSCRIPT_STAGES.map((stage) => (
                  <option key={stage.value} value={stage.value}>
                    {stage.label}
                  </option>
                ))}
              </select>
              {fieldErrors.manuscriptStatus && (
                <p id="enquiry-stage-error" className="mt-1 text-xs text-[#B42318]">
                  {fieldErrors.manuscriptStatus}
                </p>
              )}
            </div>
          </div>

          {/* Progressive Disclosure for Optional Manuscript Details */}
          <div className="pt-2">
            <button
              type="button"
              aria-expanded={showOptionalDetails}
              aria-controls="enquiry-optional-details"
              onClick={() => setShowOptionalDetails((prev) => !prev)}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0A2A66] hover:text-[#AD5528] transition-colors duration-150 cursor-pointer"
            >
              <span>
                {showOptionalDetails
                  ? 'Hide optional manuscript details'
                  : 'Add optional manuscript details (genre, language, notes)'}
              </span>
              {showOptionalDetails ? (
                <ChevronUp className="w-3.5 h-3.5" aria-hidden="true" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" aria-hidden="true" />
              )}
            </button>

            {showOptionalDetails && (
              <div
                id="enquiry-optional-details"
                className="mt-4 pt-4 border-t border-[#E2E6EC] space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label
                      htmlFor="enquiry-pen-name"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Pen name
                    </label>
                    <input
                      id="enquiry-pen-name"
                      type="text"
                      value={penName}
                      onChange={(e) => setPenName(e.target.value)}
                      placeholder="Optional"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="enquiry-language"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Book language
                    </label>
                    <input
                      id="enquiry-language"
                      type="text"
                      value={language}
                      onChange={(e) => setLanguage(e.target.value)}
                      placeholder="e.g. English, Hindi, Hinglish"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label
                      htmlFor="enquiry-genre"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Genre
                    </label>
                    <select
                      id="enquiry-genre"
                      value={genre}
                      onChange={(e) => setGenre(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Select genre</option>
                      {BOOK_GENRES.map((g) => (
                        <option key={g} value={g}>
                          {g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="enquiry-words"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Approx. word count
                    </label>
                    <input
                      id="enquiry-words"
                      type="text"
                      value={wordCount}
                      onChange={(e) => setWordCount(e.target.value)}
                      placeholder="e.g. 25,000 words"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="enquiry-timeline"
                      className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                    >
                      Target timeline
                    </label>
                    <select
                      id="enquiry-timeline"
                      value={publishTimeline}
                      onChange={(e) => setPublishTimeline(e.target.value)}
                      className={inputClass}
                    >
                      <option value="">Select timeline</option>
                      {PUBLISH_TIMELINES.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="enquiry-notes"
                    className="mb-1.5 block text-sm font-semibold text-[#1D1D1F]"
                  >
                    Questions or manuscript notes
                  </label>
                  <textarea
                    id="enquiry-notes"
                    rows={3}
                    value={manuscriptNote}
                    onChange={(e) => setManuscriptNote(e.target.value)}
                    placeholder="Share anything helpful — illustrations, formatting questions, or launch goals."
                    className={inputClass}
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Single Primary Submit Action */}
        <div className="mt-8 pt-6 border-t border-[#E2E6EC] flex flex-wrap items-center justify-between gap-4">
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex min-h-11 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] hover:bg-[#1B2D4A] px-6 py-3 text-sm font-semibold text-white transition-colors duration-150 cursor-pointer disabled:opacity-60 disabled:cursor-wait"
          >
            <Send className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>{submitting ? 'Sending enquiry…' : 'Send Free Enquiry'}</span>
          </button>

          <p className="text-xs text-[#53647C]">
            No payment required. Typically answered within 1 business day.
          </p>
        </div>
      </form>

      {/* Calm Side Guidance */}
      <aside className="lg:col-span-4 space-y-4">
        <div className="rounded-2xl bg-white border border-[#E2E6EC] p-6">
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-[#AD5528]">
            What Happens Next
          </p>
          <h3 className="mt-1.5 font-serif text-lg font-bold text-[#0A2A66]">
            Free Editorial Guidance
          </h3>
          <ol className="mt-4 space-y-3 text-[13.5px] text-[#53647C] leading-relaxed">
            <li>
              <strong className="text-[#1D1D1F]">1. Review:</strong> Our publishing coordinator checks
              your stage and format goals.
            </li>
            <li>
              <strong className="text-[#1D1D1F]">2. Clear quote:</strong> Receive transparent
              inclusions, GST, and timeline answers.
            </li>
            <li>
              <strong className="text-[#1D1D1F]">3. Zero obligation:</strong> Proceed to onboarding
              only when you feel completely ready.
            </li>
          </ol>
        </div>

        <div className="rounded-2xl bg-white border border-[#E2E6EC] p-6">
          <h3 className="text-sm font-semibold text-[#0A2A66]">Ready to start publishing?</h3>
          <p className="mt-1.5 text-xs text-[#53647C] leading-relaxed">
            If you already know your package, use the guided publishing onboarding flow to prepare
            your project and agreement step by step.
          </p>
          <button
            type="button"
            onClick={() => onSwitchToPurchase(activePlan?.id)}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#AD5528] hover:text-[#0A2A66] transition-colors cursor-pointer"
          >
            <span>Switch to publishing onboarding</span>
            <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      </aside>
    </div>
  );
};
