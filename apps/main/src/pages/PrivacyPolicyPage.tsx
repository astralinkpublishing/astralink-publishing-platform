import React from 'react';
import { motion } from 'motion/react';
import { ShieldCheck, ArrowLeft, Mail } from 'lucide-react';
import { PageId } from '../data/publishingData';

interface PrivacyPolicyPageProps {
  onNavigate: (page: PageId) => void;
}

export const PrivacyPolicyPage: React.FC<PrivacyPolicyPageProps> = ({ onNavigate }) => {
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
                <ShieldCheck className="w-3.5 h-3.5 text-[#CE6C2F]" />
                <span>Legal &amp; Compliance · Privacy &amp; Cookies Policy</span>
              </div>
              <h1 className="font-serif text-xl sm:text-2xl lg:text-3xl text-[#0A2A66] font-bold leading-tight">
                Privacy Policy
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
                  Astralink Publishing (&quot;we,&quot; &quot;our,&quot; or &quot;us&quot;) has the
                  utmost regard for the privacy of our users and the relationship we share with
                  authors, readers, and visitors. This Privacy Policy describes our privacy
                  practices with respect to information collected through our website (
                  <span className="font-semibold text-[#0A2A66]">www.astralink.in</span>),
                  applications, and any other online service that links to this Privacy Policy
                  (collectively referred to as the &quot;Sites&quot;).
                </p>
              </div>

              {/* Changes to This Privacy Policy */}
              <div className="space-y-2">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  Changes to This Privacy Policy
                </h2>
                <p>
                  As our Sites and services continue to develop, we may add new features or comply
                  with new legal requirements. We reserve the right to modify or amend the terms of
                  our Privacy Policy from time to time. If we make a material change, we will
                  provide prominent notice on the Sites. All changes will become effective after 24
                  hours of posting. Your continued use of the Sites following the posting of changes
                  will mean you accept those changes.
                </p>
                <p>
                  The Privacy Policy only extends to the information you provide to us or the
                  information otherwise collected by us through your usage of the Sites, and does
                  not extend to information procured through other offline mediums.
                </p>
              </div>

              {/* 1. The Information We Collect */}
              <div className="space-y-2.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  1. The Information We Collect
                </h2>
                <p>
                  We collect two basic types of information from you in conjunction with your use of
                  the Sites: Personal Information (information that exclusively identifies you, such
                  as your name or email) and Non-Personal Information (information about your
                  browsing habits, demographics, and site usage).
                </p>

                <div className="pl-3 border-l-2 border-[#E2EAF5] space-y-2">
                  <h3 className="text-xs font-bold text-[#0A2A66]">
                    A. Directly Provided Information
                  </h3>
                  <p>We may ask you to provide personal information when you:</p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>Submit a manuscript or publishing inquiry.</li>
                    <li>Register for an account or purchase a publishing package/books.</li>
                    <li>Sign up to receive email newsletters or marketing communications.</li>
                    <li>Participate in surveys, contests, or social media promotions.</li>
                    <li>Submit user-generated content (e.g., reviews or forum posts).</li>
                    <li>Request customer service or voluntarily communicate with us.</li>
                  </ul>
                  <p className="p-2.5 rounded-lg bg-[#FAF4EC] border border-[#CE6C2F]/30 text-[11.5px] text-[#0A2A66]">
                    <strong>Note on Intellectual Property:</strong> Any manuscript, sample chapter,
                    or synopsis you submit is collected solely for editorial evaluation and
                    publishing purposes. You retain 100% of your copyright and intellectual property
                    rights.
                  </p>
                </div>

                <div className="pl-3 border-l-2 border-[#E2EAF5] space-y-2 pt-1">
                  <h3 className="text-xs font-bold text-[#0A2A66]">
                    B. Information Collected Automatically
                  </h3>
                  <p>
                    In addition to the information you provide directly, we and our third-party
                    service providers automatically collect certain non-personal information when
                    you interact with the Sites:
                  </p>
                  <ul className="list-disc pl-5 space-y-1">
                    <li>
                      <strong className="text-[#0A2A66]">Device &amp; Usage Information:</strong> IP
                      address, browser type, log files, reading history, search terms, and time of
                      access.
                    </li>
                    <li>
                      <strong className="text-[#0A2A66]">Cookies and Web Beacons:</strong> We use
                      cookies (small text files stored on your device) to record your preferences,
                      facilitate payment transactions, and track site usage. Web beacons may be used
                      to count visitors or monitor how users navigate the Sites. You can modify your
                      browser settings to decline cookies; however, doing so may limit your access
                      to certain features.
                    </li>
                  </ul>
                </div>
              </div>

              {/* 2. How We Use Your Information */}
              <div className="space-y-2">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  2. How We Use Your Information
                </h2>
                <p>
                  We use the information we learn about you to personalize and continually improve
                  your experience with Astralink Publishing. We may use your information to:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    Evaluate your manuscript and provide you with publishing packages and services.
                  </li>
                  <li>
                    Communicate with you about your account, transactions, and publishing status.
                  </li>
                  <li>
                    Send you newsletters, offers, and promotions (you may opt-out at any time).
                  </li>
                  <li>Optimize and improve our website, products, and editorial operations.</li>
                  <li>
                    Detect, investigate, and prevent activities that may violate our policies or be
                    illegal.
                  </li>
                  <li>Perform statistical and demographic analyses of site users.</li>
                </ul>
              </div>

              {/* 3. Information Sharing and Third Parties */}
              <div className="space-y-2">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  3. Information Sharing and Third Parties
                </h2>
                <p>
                  We do not sell or rent your personal information. We may share your information
                  only under the following circumstances:
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong className="text-[#0A2A66]">Third-Party Service Providers:</strong> We
                    may share data with trusted partners who handle tasks on our behalf, such as
                    payment processing, printing, distribution, and web hosting. They do not have
                    the right to use your personal information beyond what is necessary to assist
                    us.
                  </li>
                  <li>
                    <strong className="text-[#0A2A66]">Legal Requirements:</strong> We may disclose
                    your information if required to do so by law, court order, or government request
                    to protect the rights, property, or safety of Astralink Publishing, our users,
                    or others.
                  </li>
                </ul>
              </div>

              {/* 4. Security of Your Personal Information */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  4. Security of Your Personal Information
                </h2>
                <p>
                  Astralink Publishing takes reasonable, industry-standard steps to help protect and
                  secure your personal information. However, please remember that no data storage or
                  data transmission over the Internet can be guaranteed to be 100% secure. You
                  understand, acknowledge, and agree that you transmit your personal information to
                  our Sites at your own risk.
                </p>
              </div>

              {/* 5. Identity Theft & Phishing */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  5. Identity Theft &amp; Phishing
                </h2>
                <p>
                  There may be instances when you receive a seemingly legitimate-looking email
                  asking for your personal information, such as your passwords or credit card
                  details. Astralink Publishing will never ask for your sensitive banking details or
                  passwords via email. If you receive such an email, it is likely a phishing scam.
                  Please do not respond, and report it to us immediately.
                </p>
              </div>

              {/* 6. Public Areas, Reviews, and Third-Party Links */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  6. Public Areas, Reviews, and Third-Party Links
                </h2>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong className="text-[#0A2A66]">Public Areas:</strong> Any information you
                    share in public areas of our Sites (e.g., book reviews, forums, or blog
                    comments) becomes public. Please be careful about what you disclose.
                  </li>
                  <li>
                    <strong className="text-[#0A2A66]">Third-Party Links:</strong> Our Sites may
                    contain links to third-party websites. The practices described in this Privacy
                    Policy do not apply to information gathered by these external sites. We are not
                    responsible for their privacy policies.
                  </li>
                </ul>
              </div>

              {/* 7. Children’s Privacy */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  7. Children’s Privacy
                </h2>
                <p>
                  We do not knowingly collect personal information from children under the age of 18
                  without verifiable parental consent. If we become aware that we have inadvertently
                  collected such information, we will delete it promptly. Parents or guardians may
                  contact us via email to review or delete their child&apos;s information.
                </p>
              </div>

              {/* 8. Business Transfers (Assignment) */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  8. Business Transfers (Assignment)
                </h2>
                <p>
                  As we continue to develop our business, we might sell or buy assets. In such
                  transactions, user information generally is one of the transferred business
                  assets. In the event that Astralink Publishing or substantially all of its assets
                  are acquired, your personal information will of course be one of the transferred
                  assets.
                </p>
              </div>

              {/* 9. Notice to Non-India Users */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  9. Notice to Non-India Users
                </h2>
                <p>
                  If you are located outside of India, please be aware that your personally
                  identifiable information will be transferred to, stored, and processed in India.
                  By voluntarily submitting your information to us on the Sites, you consent to this
                  transfer and storage, subject to Indian data protection laws.
                </p>
              </div>

              {/* 10. Governing Law & Dispute Resolution */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  10. Governing Law &amp; Dispute Resolution
                </h2>
                <p>
                  This Site is published by Astralink Publishing and is governed by all laws
                  applicable within the territory of India, including the Information Technology
                  Act, 2000, the IT (Reasonable Security Practices and Procedures and Sensitive
                  Personal Data or Information) Rules, 2011, and the Digital Personal Data
                  Protection (DPDP) Act, 2023.
                </p>
                <p>
                  By using the Sites, you agree that the exclusive jurisdiction for any dispute
                  arising out of or relating to this Privacy Policy shall rest in the courts of
                  Jaipur, Rajasthan, India. Disputes may be referred to Arbitration at the choice of
                  Astralink Publishing, governed as per the Arbitration and Conciliation Act, 1996.
                </p>
              </div>

              {/* 11. Your Rights: How to Opt-Out or Correct Your Information */}
              <div className="space-y-1.5">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  11. Your Rights: How to Opt-Out or Correct Your Information
                </h2>
                <p>
                  Under applicable Indian laws, you have the right to access, correct, or request
                  the deletion of your personal data.
                </p>
                <ul className="list-disc pl-5 space-y-1">
                  <li>
                    <strong className="text-[#0A2A66]">Opt-Out:</strong> You may always opt-out of
                    receiving future commercial emails and newsletters from us by clicking the
                    &quot;unsubscribe&quot; link at the bottom of our emails. Please note that
                    opting out of marketing emails will not stop transaction-related emails (e.g.,
                    updates about your published book or purchases).
                  </li>
                  <li>
                    <strong className="text-[#0A2A66]">Data Correction/Deletion:</strong> To review,
                    correct, or request the deletion of your personal information, please send us an
                    email.
                  </li>
                </ul>
              </div>

              {/* 12. Contact Us / Grievance Officer */}
              <div className="pt-3 border-t border-[#E2EAF5] space-y-2">
                <h2 className="font-serif text-sm sm:text-[15px] font-bold text-[#0A2A66]">
                  12. Contact Us / Grievance Officer
                </h2>
                <p>
                  If you have any questions, concerns, or grievances regarding this Privacy Policy
                  or how your data is handled, please reach out to our Grievance Officer directly
                  via email. For your privacy and security, all official privacy-related
                  communications are handled strictly via email.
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
                <p className="text-[11px] text-[#53647C]">
                  Please allow up to 48 business hours for our legal and support team to review and
                  respond to your inquiry.
                </p>
              </div>
            </div>
          </motion.div>
        </div>
      </section>
    </div>
  );
};
