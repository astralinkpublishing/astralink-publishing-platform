import React, { useRef, useState } from 'react';
import { ArrowUpRight, ArrowRight, Check, ChevronDown, Clock } from 'lucide-react';
import type { PageId } from '../data/publishingData';
import { AstralIcon } from '../components/icons';
import {
  ASTRALINK_EMAIL,
  ASTRALINK_EMAIL_HREF,
  ASTRALINK_PHONE_DISPLAY,
  ASTRALINK_PHONE_HREF,
  ASTRALINK_WHATSAPP_URL,
  CONTACT_TOPICS,
  ContactFormDraft,
  ContactValidationErrors,
  ReplyMethod,
  buildContactInquiryPayload,
  createInquiryId,
  getConfirmationMessage,
  submitContactInquiry,
  validateContactForm,
} from '../lib/contactInquiry';

interface ContactPageProps {
  onNavigate?: (page: PageId) => void;
}

const INITIAL_DRAFT: ContactFormDraft = {
  name: '',
  topic: '',
  message: '',
  replyMethod: '',
  whatsappNumber: '',
  phoneNumber: '',
  emailAddress: '',
};

const REPLY_OPTIONS: { id: ReplyMethod; label: string }[] = [
  { id: 'whatsapp', label: 'WhatsApp' },
  { id: 'phone', label: 'Phone call' },
  { id: 'email', label: 'Email' },
];

const container = 'mx-auto max-w-[1200px] px-5 sm:px-8 lg:px-10';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-astral-navy';
const label = 'mb-2 block text-sm font-medium text-astral-navy';
const field = (invalid = false) => 'min-h-12 w-full rounded-xl border bg-astral-paper px-3.5 py-3 text-base text-astral-navy placeholder:text-astral-slate/80 focus:border-astral-navy focus:outline-none focus:ring-2 focus:ring-astral-navy/15 ' + (invalid ? 'border-astral-copper-ink' : 'border-astral-field-border hover:border-astral-slate/60');
const primary = 'inline-flex min-h-12 items-center justify-center gap-2 rounded-xl bg-astral-navy px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-astral-matte-navy disabled:cursor-not-allowed disabled:opacity-60 motion-reduce:transition-none ' + focus;
const resources: { page: PageId; label: string; description: string; href: string }[] = [
  { page: 'plans', label: 'Publishing plans', description: 'Find the right publishing package.', href: '/plans' },
  { page: 'process', label: 'Our process', description: 'Understand each step of publication.', href: '/process' },
  { page: 'faq', label: 'FAQs', description: 'Find answers to common questions.', href: '/faq' },
];
const channels = [
  { icon: 'whatsapp', title: 'WhatsApp', description: 'Start a chat', detail: ASTRALINK_PHONE_DISPLAY, href: ASTRALINK_WHATSAPP_URL, external: true },
  { icon: 'phone', title: 'Phone', description: 'Talk to our team', detail: ASTRALINK_PHONE_DISPLAY, href: ASTRALINK_PHONE_HREF, external: false },
  { icon: 'email', title: 'Email', description: 'Write to us', detail: ASTRALINK_EMAIL, href: ASTRALINK_EMAIL_HREF, external: false },
] as const;
function FieldError({ id, message }: { id: string; message?: string }) {
  return message ? <p id={id} role="alert" className="mt-1.5 text-sm text-astral-copper-ink">{message}</p> : null;
}
const RequiredMark = () => <span aria-hidden="true" className="text-astral-copper-ink"> *</span>;

export const ContactPage: React.FC<ContactPageProps> = ({ onNavigate }) => {
  const [draft, setDraft] = useState<ContactFormDraft>(INITIAL_DRAFT);
  const [errors, setErrors] = useState<ContactValidationErrors>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitFailed, setSubmitFailed] = useState(false);
  const [submittedState, setSubmittedState] = useState<{
    inquiryId: string;
    name: string;
    replyMethod: ReplyMethod;
  } | null>(null);

  // Preserve the same reference ID across retries of an unsuccessful submission
  const pendingInquiryIdRef = useRef<string | null>(null);
  const formHeadingRef = useRef<HTMLHeadingElement>(null);
  const confirmationRef = useRef<HTMLDivElement>(null);

  const updateField = <K extends keyof ContactFormDraft>(
    key: K,
    value: ContactFormDraft[K],
    clearErrorKey?: keyof ContactValidationErrors
  ) => {
    setDraft((prev) => ({ ...prev, [key]: value }));
    if (clearErrorKey) {
      setErrors((prev) => {
        if (!prev[clearErrorKey]) return prev;
        const next = { ...prev };
        delete next[clearErrorKey];
        return next;
      });
    }
    if (submitFailed) {
      setSubmitFailed(false);
    }
  };

  const handleReplyMethodChange = (method: ReplyMethod) => {
    setDraft((prev) => ({ ...prev, replyMethod: method }));
    setErrors((prev) => {
      if (!prev.replyMethod && !prev.contactDetail) return prev;
      const next = { ...prev };
      delete next.replyMethod;
      delete next.contactDetail;
      return next;
    });
    if (submitFailed) {
      setSubmitFailed(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (submitting) return;

    const { valid, errors: validationErrors, normalizedContact } = validateContactForm(draft);
    if (!valid || !draft.replyMethod) {
      setErrors(validationErrors);
      setSubmitFailed(false);
      if (validationErrors.name) {
        document.getElementById('contact-name')?.focus();
      } else if (validationErrors.replyMethod) {
        document.getElementById('reply-method-whatsapp')?.focus();
      } else if (validationErrors.contactDetail) {
        document.getElementById('contact-reply-detail')?.focus();
      } else if (validationErrors.message) {
        document.getElementById('contact-message')?.focus();
      }
      return;
    }

    setErrors({});
    setSubmitFailed(false);
    setSubmitting(true);

    const inquiryId = pendingInquiryIdRef.current ?? createInquiryId();
    pendingInquiryIdRef.current = inquiryId;

    const payload = buildContactInquiryPayload(draft, normalizedContact, inquiryId);

    try {
      const result = await submitContactInquiry(payload);
      if (result.ok) {
        pendingInquiryIdRef.current = null;
        setSubmittedState({
          inquiryId: result.inquiryId,
          name: payload.name,
          replyMethod: draft.replyMethod,
        });
        setDraft(INITIAL_DRAFT);
        window.requestAnimationFrame(() => {
          confirmationRef.current?.focus();
        });
      } else {
        setSubmitFailed(true);
      }
    } catch {
      setSubmitFailed(true);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSendAnother = () => {
    pendingInquiryIdRef.current = null;
    setSubmittedState(null);
    setSubmitFailed(false);
    setErrors({});
    setDraft(INITIAL_DRAFT);
    window.requestAnimationFrame(() => {
      formHeadingRef.current?.focus();
    });
  };

  const activeContactFieldMeta =
    draft.replyMethod === 'whatsapp'
      ? {
          label: 'WhatsApp number',
          type: 'tel' as const,
          inputMode: 'tel' as const,
          autoComplete: 'tel',
          placeholder: '+91 98765 43210',
          value: draft.whatsappNumber,
          fieldKey: 'whatsappNumber' as const,
          hint: 'Indian 10-digit number or international number with country code.',
        }
      : draft.replyMethod === 'phone'
      ? {
          label: 'Phone number',
          type: 'tel' as const,
          inputMode: 'tel' as const,
          autoComplete: 'tel',
          placeholder: '+91 98765 43210',
          value: draft.phoneNumber,
          fieldKey: 'phoneNumber' as const,
          hint: 'Indian 10-digit number or international number with country code.',
        }
      : draft.replyMethod === 'email'
      ? {
          label: 'Email address',
          type: 'email' as const,
          inputMode: 'email' as const,
          autoComplete: 'email',
          placeholder: 'you@example.com',
          value: draft.emailAddress,
          fieldKey: 'emailAddress' as const,
          hint: undefined,
        }
      : null;

  return (
    <div className="bg-astral-mist text-astral-navy">
      <section aria-labelledby="contact-page-heading" className="pt-28 pb-7 text-center sm:pt-32 sm:pb-9">
        <div className={container}>
          <h1 id="contact-page-heading" className="font-serif text-[36px] font-semibold leading-[1.12] tracking-[-0.025em] sm:text-[48px] lg:text-[52px]">Contact Us</h1>
          <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-astral-slate sm:text-base">Every great story begins with a conversation.</p>
        </div>
      </section>

      <div className={container + ' pb-12 sm:pb-16 lg:pb-20'}>
        <section aria-label="Direct contact options" className="mx-auto max-w-[1100px]">
          <div className="grid divide-y divide-astral-ice border-y border-astral-ice sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            {channels.map(channel => (
              <a key={channel.icon} href={channel.href} target={channel.external ? '_blank' : undefined} rel={channel.external ? 'noopener noreferrer' : undefined} className={'group flex min-w-0 items-center gap-3 py-4 sm:items-start sm:px-5 sm:py-6 lg:gap-4 lg:px-7 no-underline ' + focus}>
                <AstralIcon name={channel.icon} size={36} className="h-9 w-9 shrink-0" />
                <div className="min-w-0 flex-1">
                  <h2 className="text-base font-semibold text-astral-navy">{channel.title}</h2>
                  <p className="mt-0.5 text-sm text-astral-slate">{channel.description}</p>
                  <p className="mt-1 break-words text-sm text-astral-navy">{channel.detail}</p>
                </div>
                <ArrowUpRight aria-hidden="true" size={16} className="shrink-0 text-astral-copper-ink transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 motion-reduce:transform-none" />
              </a>
            ))}
          </div>
        </section>

        <div className="mx-auto mt-8 grid max-w-[1100px] gap-8 lg:mt-10 lg:grid-cols-[minmax(0,1.65fr)_minmax(0,1fr)] lg:gap-12">
          <section aria-labelledby="contact-form-heading" className="min-w-0 rounded-2xl border border-astral-ice bg-astral-paper p-5 sm:p-8 lg:p-9">
            <header className="mb-7">
              <h2 id="contact-form-heading" ref={formHeadingRef} tabIndex={-1} className="font-serif text-[26px] font-semibold leading-tight tracking-[-0.02em] sm:text-[30px] focus:outline-none">Send us a message</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-astral-slate">Tell us how we can help with your manuscript or publishing project.</p>
            </header>
            {submittedState ? (
              <div ref={confirmationRef} tabIndex={-1} role="status" aria-live="polite" className="space-y-5 focus:outline-none">
                <div className="flex items-start gap-3">
                  <AstralIcon name="confirmed-seal" size={36} className="shrink-0" />
                  <div className="min-w-0">
                    <h3 className="font-serif text-xl font-semibold">Message received</h3>
                    <p className="mt-2 text-sm leading-relaxed text-astral-slate">{getConfirmationMessage(submittedState.name, submittedState.replyMethod)}</p>
                    <p className="mt-2 break-words text-xs tabular-nums text-astral-slate">Reference: {submittedState.inquiryId}</p>
                  </div>
                </div>
                <button type="button" onClick={handleSendAnother} className={primary}>Send another message</button>
              </div>
            ) : (
              <form noValidate onSubmit={handleSubmit} className="space-y-5">
                <fieldset disabled={submitting} className="min-w-0 space-y-5">
                  <legend className="sr-only">Your inquiry details</legend>
                  <div>
                    <label htmlFor="contact-name" className={label}>Your name<RequiredMark /></label>
                    <input id="contact-name" name="name" type="text" autoComplete="name" required value={draft.name} onChange={e => updateField('name', e.target.value, 'name')} aria-invalid={Boolean(errors.name)} aria-describedby={errors.name ? 'contact-name-error' : undefined} className={field(Boolean(errors.name))} placeholder="Full name" />
                    <FieldError id="contact-name-error" message={errors.name} />
                  </div>
                  <div>
                    <label htmlFor="contact-topic" className={label}>Topic <span className="font-normal text-astral-slate">(optional)</span></label>
                    <div className="relative">
                      <select id="contact-topic" name="topic" value={draft.topic} onChange={e => updateField('topic', e.target.value)} className={field() + ' appearance-none pr-10'}>
                        <option value="">Select a topic</option>
                        {CONTACT_TOPICS.map(topic => <option key={topic} value={topic}>{topic}</option>)}
                      </select>
                      <ChevronDown aria-hidden="true" size={16} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-astral-slate" />
                    </div>
                  </div>
                  <fieldset aria-describedby={errors.replyMethod ? 'contact-reply-method-error' : undefined} className="min-w-0">
                    <legend className={label}>Preferred reply method<RequiredMark /></legend>
                    <div className="grid grid-cols-3 gap-1.5 sm:gap-2">
                      {REPLY_OPTIONS.map(option => {
                        const selected = draft.replyMethod === option.id;
                        const id = 'reply-method-' + option.id;
                        return (
                          <label key={option.id} htmlFor={id} className={'flex min-h-12 min-w-0 cursor-pointer items-center justify-center gap-1 rounded-lg border px-1.5 py-2 text-center text-xs font-medium leading-tight sm:gap-2 sm:px-2 sm:text-sm focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-astral-navy ' + (selected ? 'border-astral-navy bg-astral-mist text-astral-navy' : 'border-astral-field-border bg-astral-paper text-astral-slate hover:border-astral-navy')}>
                            <input id={id} type="radio" name="replyMethod" value={option.id} checked={selected} onChange={() => handleReplyMethodChange(option.id)} required className="sr-only" />
                            <span aria-hidden="true" className={'flex h-3.5 w-3.5 shrink-0 items-center justify-center rounded-full border ' + (selected ? 'border-astral-navy bg-astral-navy text-white' : 'border-astral-slate')}>
                              {selected && <Check size={10} strokeWidth={3} />}
                            </span>
                            <span>{option.label}</span>
                          </label>
                        );
                      })}
                    </div>
                    <FieldError id="contact-reply-method-error" message={errors.replyMethod} />
                  </fieldset>
                  {activeContactFieldMeta && (
                    <div>
                      <label htmlFor="contact-reply-detail" className={label}>{activeContactFieldMeta.label}<RequiredMark /></label>
                      <input id="contact-reply-detail" name={activeContactFieldMeta.fieldKey} type={activeContactFieldMeta.type} inputMode={activeContactFieldMeta.inputMode} autoComplete={activeContactFieldMeta.autoComplete} value={activeContactFieldMeta.value} onChange={e => updateField(activeContactFieldMeta.fieldKey, e.target.value, 'contactDetail')} placeholder={activeContactFieldMeta.placeholder} required aria-invalid={Boolean(errors.contactDetail)} aria-describedby={errors.contactDetail ? 'contact-reply-detail-error' : activeContactFieldMeta.hint ? 'contact-reply-detail-hint' : undefined} className={field(Boolean(errors.contactDetail))} />
                      {activeContactFieldMeta.hint && !errors.contactDetail && <p id="contact-reply-detail-hint" className="mt-1.5 text-xs leading-relaxed text-astral-slate">{activeContactFieldMeta.hint}</p>}
                      <FieldError id="contact-reply-detail-error" message={errors.contactDetail} />
                    </div>
                  )}
                  <div>
                    <label htmlFor="contact-message" className={label}>Your message<RequiredMark /></label>
                    <textarea id="contact-message" name="message" rows={4} required value={draft.message} onChange={e => updateField('message', e.target.value, 'message')} placeholder="What would you like to know?" aria-invalid={Boolean(errors.message)} aria-describedby={errors.message ? 'contact-message-error' : undefined} className={field(Boolean(errors.message)) + ' min-h-32 resize-y leading-relaxed'} />
                    <FieldError id="contact-message-error" message={errors.message} />
                  </div>
                </fieldset>
                {submitFailed && <div role="alert" className="rounded-xl border border-astral-copper-ink/40 p-4 text-sm leading-relaxed text-astral-navy">We couldn’t send your message. Please try again or <a href={ASTRALINK_WHATSAPP_URL} target="_blank" rel="noopener noreferrer" className={'font-semibold underline underline-offset-4 ' + focus}>contact us on WhatsApp</a>.</div>}
                <div className="border-t border-astral-ice pt-5">
                  <button type="submit" disabled={submitting} aria-busy={submitting} className={primary + ' w-full sm:w-auto'}>{submitting ? 'Sending…' : 'Send message'} {!submitting && <ArrowRight size={16} aria-hidden="true" />}</button>
                  <p className="mt-3 text-xs leading-relaxed text-astral-slate">We’ll use your contact details to respond to this inquiry. <a href="/privacy" onClick={onNavigate ? e => { e.preventDefault(); onNavigate('privacy'); } : undefined} className={'underline underline-offset-4 ' + focus}>Privacy policy</a>.</p>
                </div>
              </form>
            )}
          </section>

          <aside aria-labelledby="contact-information-heading" className="min-w-0 lg:pt-5">
            <h2 id="contact-information-heading" className="font-serif text-[26px] font-semibold tracking-[-0.02em]">Good to know</h2>
            <div className="mt-5 divide-y divide-astral-ice border-y border-astral-ice">
              <section className="flex items-start gap-3 py-5" aria-labelledby="contact-hours-heading">
                <Clock size={24} aria-hidden="true" className="mt-0.5 shrink-0 text-astral-copper-ink" />
                <div>
                  <h3 id="contact-hours-heading" className="font-semibold">Business hours</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-astral-slate">Monday–Saturday<br />10:00 AM–6:00 PM IST</p>
                </div>
              </section>
              <section className="flex items-start gap-3 py-5" aria-labelledby="postal-address-heading">
                <AstralIcon name="location-pin" size={26} className="shrink-0" />
                <div className="min-w-0">
                  <h3 id="postal-address-heading" className="font-semibold">Postal address</h3>
                  <address className="mt-1.5 text-sm not-italic leading-relaxed text-astral-slate">Astralink Publishing<br />16-A, Shankar Vihar Vistar,<br />Behind Riddhi Siddhi, Gopalpura Bypass,<br />Jaipur, Rajasthan – 302018</address>
                </div>
              </section>
            </div>
            <nav aria-labelledby="contact-resources-heading" className="mt-7">
              <h3 id="contact-resources-heading" className="font-serif text-xl font-semibold">Helpful resources</h3>
              <div className="mt-2 divide-y divide-astral-ice">
                {resources.map(resource => <a key={resource.page} href={resource.href} onClick={onNavigate ? e => { if (!e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey) { e.preventDefault(); onNavigate(resource.page); } } : undefined} className={'group flex min-h-12 items-center justify-between gap-3 py-3 no-underline ' + focus}>
                  <span><span className="block text-sm font-semibold text-astral-navy group-hover:underline underline-offset-4">{resource.label}</span><span className="mt-1 block text-sm text-astral-slate">{resource.description}</span></span>
                  <ArrowUpRight size={16} aria-hidden="true" className="shrink-0 text-astral-copper-ink" />
                </a>)}
              </div>
            </nav>
          </aside>
        </div>
      </div>
    </div>
  );
};
