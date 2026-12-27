import { MONEY_BACK_WINDOW, MONEY_BACK_REFUND, MONEY_BACK_LIMIT } from '../lib/refundPolicy';
import React from 'react';
import { motion } from 'motion/react';
import { FileText, ArrowLeft, Mail } from 'lucide-react';
import { PageId } from '../data/publishingData';

interface TermsAndConditionsPageProps {
  onNavigate: (page: PageId) => void;
}

export const TermsAndConditionsPage: React.FC<TermsAndConditionsPageProps> = ({ onNavigate }) => {
  return (
    <div className="bg-[#F5F8FC] text-[#0A2A66] min-h-screen overflow-hidden">
      {/* 1. COMPACT CELESTIAL AURA HEADER */}
      <section className="relative bg-celestial-aura text-[#0A2A66] pt-20 pb-6 sm:pt-24 sm:pb-8 overflow-hidden border-b border-[#E2EAF5]">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 relative z-10">
          <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
            <motion.div
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.4 }}
            >
              <div className="inline-flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.2em] text-[#AD5528] mb-1">
                <FileText className="w-3.5 h-3.5 text-[#CE6C2F]" />
                <span>Legal &amp; Compliance · Terms of Use</span>
              </div>
              <h1 className="font-serif text-xl sm:text-2xl lg:text-3xl text-[#0A2A66] font-bold leading-tight">
                Terms and Conditions
              </h1>
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-[#53647C] mt-1.5 tabular-nums">
                <span>Effective Date: November 15, 2026</span>
                <span>·</span>
                <span>Last Updated: November 15, 2026</span>
              </div>
            </motion.div>

            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="self-start sm:self-auto inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-[#F5F8FC] border border-[#E2EAF5] text-[11px] font-semibold text-[#0A2A66] transition-colors cursor-pointer shadow-xs"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#CE6C2F]" />
              <span>Back to Home</span>
            </button>
          </div>
        </div>
      </section>

      {/* 2. COMPACT SMALL-FONT LEGAL DOCUMENT CONTAINER */}
      <section className="py-8 sm:py-10">
        <div className="max-w-4xl mx-auto px-4 sm:px-6">
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.45 }}
            className="rounded-2xl bg-white border border-[#E2EAF5] shadow-[0_14px_40px_rgba(13,27,51,0.06)] overflow-hidden"
          >
            <div className="h-[2.5px] w-full bg-copper-metallic" />

            <div className="p-5 sm:p-8 text-[12px] sm:text-[12.5px] text-[#53647C] leading-[1.7] space-y-5">
              {/* Intro */}
              <div className="space-y-2.5 pb-4 border-b border-[#E2EAF5]">
                <div className="flex flex-wrap items-center gap-4 text-[11px] font-semibold text-[#0A2A66] tabular-nums">
                  <span>Effective Date: November 15, 2026</span>
                  <span className="text-[#CE6C2F]">·</span>
                  <span>Last Updated: November 15, 2026</span>
                </div>
                <p>
                  Welcome to Astralink Publishing (&quot;we,&quot; &quot;our,&quot; or
                  &quot;us&quot;). These Terms and Conditions (&quot;Terms&quot;) govern your access
                  to and use of our website (
                  <span className="font-semibold text-[#0A2A66]">www.astralink.in</span>), including
                  any content, functionality, and services offered on or through the website
                  (collectively, the &quot;Sites&quot;).
                </p>
                <p>
                  By accessing or using the Sites, you agree to be bound by these Terms and our{' '}
                  <button
                    type="button"
                    onClick={() => onNavigate('privacy')}
                    className="text-[#AD5528] font-semibold hover:underline cursor-pointer"
                  >
                    Privacy Policy
                  </button>
                  . If you do not agree to these Terms, please do not use our Sites.
                </p>
              </div>

              {/* 1. Changes to Terms */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  1. Changes to Terms
                </h2>
                <p>
                  We reserve the right to update, change, or replace any part of these Terms at any
                  time without prior notice. It is your responsibility to check this page
                  periodically for changes. Your continued use of or access to the website following
                  the posting of any changes constitutes acceptance of those changes.
                </p>
              </div>

              {/* 2. Intellectual Property Rights */}
              <div className="space-y-2.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  2. Intellectual Property Rights
                </h2>

                <div className="pl-3 border-l-2 border-[#E2EAF5] space-y-1.5">
                  <h3 className="text-xs font-bold text-[#0A2A66]">
                    A. Astralink Publishing’s Content
                  </h3>
                  <p>
                    All content on this Site, including but not limited to text, graphics, logos,
                    button icons, images, audio clips, digital downloads, data compilations, and
                    software, is the property of Astralink Publishing or its content suppliers and
                    is protected by Indian and international copyright, trademark, and other
                    intellectual property laws. You may not modify, copy, reproduce, republish,
                    upload, post, transmit, or distribute any material from this Site without our
                    prior written consent.
                  </p>
                </div>

                <div className="pl-3 border-l-2 border-[#E2EAF5] space-y-2 pt-1">
                  <h3 className="text-xs font-bold text-[#0A2A66]">
                    B. User-Submitted Content &amp; Manuscripts
                  </h3>
                  <p>
                    We understand the immense value of your literary work. Submitting a manuscript,
                    sample chapter, or book proposal through our website does NOT transfer your
                    copyright to Astralink Publishing. You retain 100% of your intellectual property
                    rights.
                  </p>
                  <p className="p-2.5 rounded-lg bg-[#FAF4EC] border border-[#CE6C2F]/30 text-[11.5px] text-[#0A2A66]">
                    <strong>Please note:</strong> Submitting your details via our website
                    constitutes an inquiry for publishing services. It does not establish a formal
                    or binding publishing agreement. Any official commitment to publish will be
                    governed by a separate, mutually signed &quot;Publishing Agreement.&quot;
                  </p>
                </div>
              </div>

              {/* 3. Cancellation and Refund Policy */}
              <div className="space-y-2">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  3. Cancellation and Refund Policy
                </h2>
                <p>We offer a 15-day, 100% money-back guarantee for new publishing package purchases made under this policy.</p>
                <ul className="list-disc pl-5 space-y-1">
                  <li><strong className="text-[#0A2A66]">15-Day Window:</strong> {MONEY_BACK_WINDOW}</li>
                  <li><strong className="text-[#0A2A66]">Full Refund:</strong> {MONEY_BACK_REFUND}</li>
                  <li><strong className="text-[#0A2A66]">Requesting a Refund:</strong> Contact connect@astralink.in with your order or invoice reference.</li>
                  <li>{MONEY_BACK_LIMIT}</li>
                </ul>
              </div>

              {/* 4. User Conduct and Restrictions */}
              <div className="space-y-2">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  4. User Conduct and Restrictions
                </h2>
                <p>When using our Sites, you agree NOT to:</p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    Use the Sites in any way that violates any applicable national, state, local, or
                    international law or regulation.
                  </li>
                  <li>
                    Submit any content or manuscript that is plagiarized, defamatory, obscene,
                    fraudulent, or infringes upon the intellectual property rights of any third
                    party.
                  </li>
                  <li>
                    Attempt to gain unauthorized access to, interfere with, damage, or disrupt any
                    parts of the Sites, the server on which the Sites are stored, or any database
                    connected to the Sites.
                  </li>
                  <li>
                    Introduce any viruses, trojan horses, worms, logic bombs, or other material that
                    is malicious or technologically harmful.
                  </li>
                </ul>
              </div>

              {/* 5. User-Generated Content (Reviews and Forums) */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  5. User-Generated Content (Reviews and Forums)
                </h2>
                <p>
                  If you post reviews, comments, or other content on public areas of the Sites, you
                  grant Astralink Publishing a non-exclusive, royalty-free, perpetual, and
                  irrevocable right to use, reproduce, modify, adapt, publish, and display such
                  content. We reserve the right (but not the obligation) to remove or edit any
                  user-generated content that violates these Terms.
                </p>
              </div>

              {/* 6. Third-Party Links */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  6. Third-Party Links
                </h2>
                <p>
                  Our Sites may contain links to third-party websites or services that are not owned
                  or controlled by Astralink Publishing. We have no control over, and assume no
                  responsibility for, the content, privacy policies, or practices of any third-party
                  websites. You access them at your own risk.
                </p>
              </div>

              {/* 7. Disclaimer of Warranties */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  7. Disclaimer of Warranties
                </h2>
                <p>
                  The Sites and all information, content, materials, and services included on or
                  otherwise made available to you are provided by Astralink Publishing on an
                  &quot;as is&quot; and &quot;as available&quot; basis. We make no representations
                  or warranties of any kind, express or implied, as to the operation of the Sites or
                  the accuracy, completeness, or reliability of the content. You expressly agree
                  that your use of the Sites is at your sole risk.
                </p>
              </div>

              {/* 8. Limitation of Liability */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  8. Limitation of Liability
                </h2>
                <p>
                  To the fullest extent permitted by applicable law, Astralink Publishing, its
                  directors, employees, affiliates, or agents shall not be liable for any indirect,
                  incidental, special, consequential, or punitive damages, including but not limited
                  to loss of profits, data, use, or goodwill, arising out of or related to your use
                  of, or inability to use, the Sites.
                </p>
              </div>

              {/* 9. Indemnification */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  9. Indemnification
                </h2>
                <p>
                  You agree to indemnify, defend, and hold harmless Astralink Publishing and its
                  affiliates, officers, directors, employees, and agents from and against any and
                  all claims, liabilities, damages, losses, costs, expenses, or fees (including
                  reasonable attorneys&apos; fees) arising from your violation of these Terms or
                  your use of the Sites, including but not limited to any claim that a manuscript or
                  content you submitted infringes upon a third party&apos;s intellectual property
                  rights.
                </p>
              </div>

              {/* 10. Governing Law and Jurisdiction */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  10. Governing Law and Jurisdiction
                </h2>
                <p>
                  These Terms and your use of the Sites shall be governed by and construed in
                  accordance with the laws of India. Any legal suit, action, or proceeding arising
                  out of, or related to, these Terms or the Sites shall be instituted exclusively in
                  the competent courts located in Jaipur, Rajasthan, India. By using the Sites, you
                  waive any and all objections to the exercise of jurisdiction over you by such
                  courts and to venue in such courts.
                </p>
              </div>

              {/* 11. Contact Information */}
              <div className="pt-3 border-t border-[#E2EAF5] space-y-2">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  11. Contact Information
                </h2>
                <p>
                  If you have any questions or concerns regarding these Terms and Conditions, please
                  contact our administrative desk. All official queries related to terms, policies,
                  and legal matters are handled strictly via email.
                </p>
                <div className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-[#F5F8FC] border border-[#E2EAF5] text-xs font-semibold text-[#0A2A66]">
                  <Mail className="w-3.5 h-3.5 text-[#CE6C2F]" />
                  <span>Email:</span>
                  <a
                    href="mailto:connect@astralink.in"
                    className="text-[#AD5528] hover:underline font-bold"
                  >
                    connect@astralink.in
                  </a>
                </div>
              </div>
            </div>
          </motion.div>
        </div>
      </section>
    </div>
  );
};
