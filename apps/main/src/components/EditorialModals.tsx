import { MONEY_BACK_WINDOW, MONEY_BACK_REFUND, MONEY_BACK_LIMIT } from '../lib/refundPolicy';
import React, { useState, useEffect } from 'react';
import { X, ArrowUpRight, MessageCircle, CheckCircle2, BookOpen, Send, Sparkles, User } from 'lucide-react';
import { submitPublicForm, generateIdempotentSubmissionId } from '../services/publicSubmissionService';
import { PUBLISHING_PLANS } from '../data/publishingData';

interface ConsultationModalProps {
  isOpen: boolean;
  initialPlan?: string;
  onClose: () => void;
}

export const ConsultationModal: React.FC<ConsultationModalProps> = ({
  isOpen,
  initialPlan,
  onClose,
}) => {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [plan, setPlan] = useState(initialPlan || 'Galaxy Plan (₹3,999)');
  const [message, setMessage] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedId, setSubmittedId] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const pendingIdRef = React.useRef<string | null>(null);

  useEffect(() => {
    if (initialPlan) setPlan(initialPlan);
  }, [initialPlan]);

  if (!isOpen) return null;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    if (!name.trim() || !phone.trim() || !email.trim()) return;
    setSubmitting(true);
    setSubmitError(null);
    if (!pendingIdRef.current) {
      pendingIdRef.current = generateIdempotentSubmissionId('INQ');
    }
    const inqId = pendingIdRef.current;
    try {
      const payload = {
        inquiryId: inqId,
        type: 'Quick Consultation Modal',
        name: name.trim(),
        phone: phone.trim(),
        email: email.trim(),
        selectedPlan: plan,
        message: message.trim() || 'Requested publishing callback',
        status: 'New',
        timestamp: new Date().toISOString(),
      };
      const result = await submitPublicForm({
        submissionId: inqId,
        emailSubject: `New Publishing Callback (${inqId}) - ${name.trim()}`,
        fromName: 'Astralink Consultation Modal',
        replyTo: email.trim(),
        firestorePayload: payload,
      });
      if (!result.ok) {
        setSubmitError(
          result.errorMessage ||
            'Unable to confirm submission right now. Please retry or reach us on WhatsApp at +91 73750 70711.'
        );
        return;
      }
      pendingIdRef.current = null;
      setSubmittedId(inqId);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0D1B33]/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg bg-[#F5F8FC] border border-[#E2EAF5] rounded-2xl overflow-hidden text-[#0A2A66] shadow-[0_25px_70px_rgba(13,27,51,0.45)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2.5px] bg-copper-metallic w-full" />
        <div className="p-6 sm:p-8 relative">
        <button
          onClick={onClose}
          className="absolute top-5 right-5 w-9 h-9 rounded-full bg-white border border-[#E2EAF5] flex items-center justify-center text-[#53647C] hover:text-[#0A2A66] cursor-pointer"
        >
          <X className="w-4 h-4" />
        </button>

        {submittedId ? (
          <div className="py-6 text-center space-y-4">
            <CheckCircle2 className="w-12 h-12 text-[#CE6C2F] mx-auto" />
            <div className="text-xs uppercase tracking-[0.14em] text-[#AD5528] font-bold tabular-nums">
              Reference: {submittedId}
            </div>
            <h3 className="font-serif text-2xl text-[#0A2A66] font-bold">
              Consultation Request Received!
            </h3>
            <p className="text-sm text-[#53647C]">
              Our Jaipur publishing consultant will reach out to you within 24 hours.
            </p>
            <button
              onClick={() => {
                setSubmittedId(null);
                onClose();
              }}
              className="px-6 py-2.5 rounded-lg bg-[#0A2A66] hover:bg-[#1B2D4A] text-white text-xs uppercase tracking-[0.12em] font-semibold cursor-pointer"
            >
              Done
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] uppercase tracking-[0.15em] text-[#AD5528] font-bold mb-1">
                <Sparkles className="w-3.5 h-3.5 text-[#CE6C2F]" />
                Complimentary Editorial Callback
              </div>
              <h2 className="font-serif text-2xl text-[#0A2A66] font-bold">
                Request Instant Publishing Guidance
              </h2>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-[0.11em] font-semibold text-[#0A2A66] mb-1">
                Full Name *
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter your full name"
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#E2EAF5] text-sm text-[#0A2A66] placeholder:text-[#53647C]/70 focus:outline-none focus:border-[#0A2A66]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs uppercase tracking-[0.11em] font-semibold text-[#0A2A66] mb-1">
                  Phone / WhatsApp *
                </label>
                <input
                  type="tel"
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="+91 98765 43210"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#E2EAF5] text-sm text-[#0A2A66] placeholder:text-[#53647C]/70 tabular-nums focus:outline-none focus:border-[#0A2A66]"
                />
              </div>
              <div>
                <label className="block text-xs uppercase tracking-[0.11em] font-semibold text-[#0A2A66] mb-1">
                  Email Address *
                </label>
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="author@example.com"
                  className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#E2EAF5] text-sm text-[#0A2A66] placeholder:text-[#53647C]/70 focus:outline-none focus:border-[#0A2A66]"
                />
              </div>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-[0.11em] font-semibold text-[#0A2A66] mb-1">
                Preferred Plan
              </label>
              <select
                value={plan}
                onChange={(e) => setPlan(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#E2EAF5] text-sm text-[#0A2A66] focus:outline-none focus:border-[#0A2A66]"
              >
                {PUBLISHING_PLANS.map((p) => (
                  <option key={p.id} value={`${p.name} (${p.price})`}>
                    {p.name} — {p.price} ({p.subtitle})
                  </option>
                ))}
                <option value="Need Recommendation">Help Me Choose the Best Plan</option>
              </select>
            </div>

            <div>
              <label className="block text-xs uppercase tracking-[0.11em] font-semibold text-[#0A2A66] mb-1">
                Note (Optional)
              </label>
              <textarea
                rows={2}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Book genre, approximate word count, or questions..."
                className="w-full px-3.5 py-2.5 rounded-lg bg-white border border-[#E2EAF5] text-sm text-[#0A2A66] placeholder:text-[#53647C]/70 focus:outline-none focus:border-[#0A2A66]"
              />
            </div>

            {submitError && (
              <div
                role="alert"
                className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs font-medium text-red-700 leading-relaxed"
              >
                {submitError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting}
              className="w-full py-3.5 rounded-lg bg-[#AD5528] hover:bg-[#934620] text-white text-xs uppercase tracking-[0.12em] font-bold flex items-center justify-center gap-2 cursor-pointer shadow-[0_8px_22px_rgba(173,85,40,0.28)] transition-colors"
            >
              <Send className="w-4 h-4" />
              {submitting ? 'Submitting...' : 'Request Editorial Callback'}
            </button>
          </form>
        )}
        </div>
      </div>
    </div>
  );
};

/* ==========================================
   4. LEGAL DOCUMENT MODAL (Terms, Privacy, Refund)
   ========================================== */
interface LegalDocumentModalProps {
  docType: 'terms' | 'privacy' | 'refund' | null;
  onClose: () => void;
}

export const LegalDocumentModal: React.FC<LegalDocumentModalProps> = ({ docType, onClose }) => {
  if (!docType) return null;

  const titles = {
    terms: 'Terms & Conditions of Publishing',
    privacy: 'Author & Reader Privacy Policy',
    refund: 'Cancellation & Refund Policy',
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0D1B33]/75 backdrop-blur-md flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-2xl bg-[#F5F8FC] border border-[#E2EAF5] rounded-2xl overflow-hidden text-[#0A2A66] shadow-2xl my-8 max-h-[85vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="h-[2.5px] bg-copper-metallic w-full shrink-0" />
        <div className="p-6 sm:p-10 overflow-y-auto">
        <div className="flex items-start justify-between pb-4 mb-6 border-b border-[#E2EAF5]">
          <div>
            <div className="text-[10px] uppercase tracking-[0.15em] text-[#AD5528] font-bold">
              ✦ Astralink Publishing · Official Policy
            </div>
            <h2 className="font-serif text-2xl sm:text-3xl text-[#0A2A66] font-bold mt-1">
              {titles[docType]}
            </h2>
          </div>
          <button
            onClick={onClose}
            className="w-9 h-9 rounded-full bg-white border border-[#E2EAF5] flex items-center justify-center text-[#53647C] hover:text-[#0A2A66] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="space-y-4 text-sm text-[#53647C] leading-relaxed">
          {docType === 'terms' && (
            <>
              <p>
                <strong className="text-[#0A2A66]">1. Author Copyright & Ownership:</strong> The Author retains 100% copyright
                and intellectual property rights to the manuscript at all times. Astralink
                Publishing is granted a non-exclusive license to format, print, distribute, and
                market the work under the selected publishing plan.
              </p>
              <p>
                <strong className="text-[#0A2A66]">2. Content Originality:</strong> The Author warrants that the submitted
                manuscript is original, does not infringe upon any third-party copyright, and
                contains no unlawful or defamatory material.
              </p>
              <p>
                <strong className="text-[#0A2A66]">3. Proof Approval:</strong> No manuscript goes to print or digital release
                without the Author’s final proof sign-off on both interior typesetting and cover
                artwork.
              </p>
              <p>
                <strong className="text-[#0A2A66]">4. Royalties:</strong> Author royalties (100% net profit on Starlite, Nova,
                Galaxy, and Infinity plans; 75% on Orbit plan) are tracked via the Official Author
                Portal and disbursed to the Author’s registered bank/UPI account.
              </p>
            </>
          )}

          {docType === 'privacy' && (
            <>
              <p>
                <strong className="text-[#0A2A66]">1. Confidentiality of Manuscripts:</strong> All manuscripts, working drafts,
                and author files shared with Astralink Publishing are treated with strict editorial
                confidentiality and are never shared with unauthorized third parties.
              </p>
              <p>
                <strong className="text-[#0A2A66]">2. Personal & Banking Information:</strong> Author contact details and
                payout coordinates are used exclusively for project communication, ISBN registration,
                and royalty disbursements.
              </p>
            </>
          )}

          {docType === 'refund' && (
            <>
              <p>{MONEY_BACK_WINDOW}</p>
              <p>{MONEY_BACK_REFUND}</p>
              <p>Contact connect@astralink.in with your order or invoice reference to request a refund.</p>
              <p>{MONEY_BACK_LIMIT}</p>
            </>
          )}
        </div>

        <div className="mt-8 pt-4 border-t border-[#E2EAF5] flex justify-end">
          <button
            onClick={onClose}
            className="px-6 py-2.5 rounded-lg bg-[#0A2A66] hover:bg-[#1B2D4A] text-white text-xs uppercase tracking-[0.12em] font-semibold cursor-pointer"
          >
            Close Policy
          </button>
        </div>
        </div>
      </div>
    </div>
  );
};
