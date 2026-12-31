import React from 'react';
import { ArrowUpRight, Clock } from 'lucide-react';
import type { PageId } from '../data/publishingData';
import { AstralIcon } from '../components/icons';
import { FirstPartyContactForm } from '../components/publish/PublishWithUsTrustExperience';
import {
  ASTRALINK_EMAIL,
  ASTRALINK_EMAIL_HREF,
  ASTRALINK_PHONE_DISPLAY,
  ASTRALINK_PHONE_HREF,
  ASTRALINK_WHATSAPP_URL,
} from '../lib/contactInquiry';

interface ContactPageProps {
  onNavigate?: (page: PageId) => void;
}

const container = 'mx-auto max-w-[1200px] px-5 sm:px-8 lg:px-10';
const focus = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-astral-navy';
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

export const ContactPage: React.FC<ContactPageProps> = ({ onNavigate }) => {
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
              <h2 id="contact-form-heading" className="font-serif text-[26px] font-semibold leading-tight tracking-[-0.02em] sm:text-[30px]">Send us a message</h2>
              <p className="mt-2 text-[15px] leading-relaxed text-astral-slate">Tell us how we can help with your manuscript or publishing project.</p>
            </header>
            <FirstPartyContactForm />
            <p className="mt-4 text-xs leading-relaxed text-astral-slate">We’ll use your contact details to respond to this inquiry. <a href="/privacy" onClick={onNavigate ? e => { e.preventDefault(); onNavigate('privacy'); } : undefined} className={'underline underline-offset-4 ' + focus}>Privacy policy</a>.</p>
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
