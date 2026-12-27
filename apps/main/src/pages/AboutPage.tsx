import React, { useEffect, useState } from 'react';
import { PUBLISHING_SERVICES, type PageId } from '../data/publishingData';
import { AstralIcon, SERVICE_ICON_MAP, type AstralIconName } from '../components/icons';
import { authorImage, authorReview, loadAuthorCatalogue } from '../lib/authorCatalogue';
import type { PublicBookRecord } from '../lib/authorCatalogue/publicCatalogueProjection';

interface AboutPageProps {
  onNavigate: (page: PageId) => void;
}

const focus = 'focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#0A2A66]';
const container = 'mx-auto max-w-[1120px] px-5 sm:px-8 lg:px-10';
const heading = 'font-serif text-[28px] font-medium leading-tight tracking-[-0.025em] text-[#0A2A66] sm:text-[36px]';
const primary = 'inline-flex min-h-12 items-center justify-center rounded-[14px] bg-[#0A2A66] px-6 py-3 text-sm font-semibold text-white transition-colors hover:bg-[#14377A] ' + focus;
const secondary = 'inline-flex min-h-12 items-center justify-center rounded-[14px] border border-[#D5D9E0] bg-white px-6 py-3 text-sm font-semibold text-[#0A2A66] transition-colors hover:bg-[#F5F7FA] ' + focus;

const principles: { icon: AstralIconName; title: string; description: string }[] = [
  { icon: 'copyright', title: 'Author first', description: 'Your voice and creative rights remain yours. You review and approve your proofs before publication.' },
  { icon: 'quality-craft', title: 'Thoughtful craft', description: 'From cover design to typography, we give each book the care its content deserves.' },
  { icon: 'transparent-pricing', title: 'Transparency', description: 'Clear plan inclusions, agreed costs and royalty terms help you make informed publishing decisions.' },
];

// Keep About copy short and scoped to plan inclusions; the shared service
// identifiers, titles and icons remain the canonical site-wide vocabulary.
const serviceCopy: Record<string, string> = {
  '01': 'Original covers designed for your genre, in print and digital formats.',
  '02': 'Readable typography and carefully composed pages for supported languages.',
  '03': 'ISBN and barcode allocation where included in your plan.',
  '04': 'Digital editions prepared for compatible e-readers and devices.',
  '05': 'Paperback and digital production, with print-on-demand where available.',
  '06': 'Book listings and distribution across the channels included in your plan.',
  '07': 'Launch graphics, author profiles and shareable book links, where included.',
};

function PublishedBook({ book }: { book: PublicBookRecord }) {
  const [failed, setFailed] = useState(false);
  const src = authorImage(book.cover);
  return (
    <article className="min-w-0">
      <div className="flex aspect-[4/5] items-center justify-center rounded-[16px] bg-[#F5F7FA] p-4 sm:p-5">
        {src && !failed ? (
          <img src={src} alt={'Cover of ' + book.title} loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setFailed(true)} className="h-full w-full object-contain" />
        ) : (
          <AstralIcon name="paperback-ebook" size={56} />
        )}
      </div>
      <h3 className="mt-3 break-words font-sans text-[15px] font-semibold leading-snug text-[#0A2A66]">{book.title}</h3>
      <p className="mt-1 break-words text-sm text-[#53647C]">{book.authorName}</p>
    </article>
  );
}

export const AboutPage: React.FC<AboutPageProps> = ({ onNavigate }) => {
  const [books, setBooks] = useState<PublicBookRecord[]>([]);
  useEffect(() => {
    // The About page is public-facing: do not use development catalogue samples.
    if (authorReview) return;
    const controller = new AbortController();
    loadAuthorCatalogue(controller.signal).then(catalogue => {
      if (!controller.signal.aborted) {
        setBooks(catalogue.books.filter(book => Boolean(authorImage(book.cover))).slice(0, 3));
      }
    }).catch(() => {
      // Keep the directory link available even when the catalogue is unavailable.
    });
    return () => controller.abort();
  }, []);

  return (
    <div className="bg-white text-[#0A2A66]">
      <section aria-labelledby="about-title" className="px-5 pt-28 pb-12 text-center sm:pt-32 sm:pb-16 lg:pt-36 lg:pb-20">
        <p className="text-sm font-medium text-[#53647C]">About Astralink Publishing</p>
        <h1 id="about-title" className="mx-auto mt-5 max-w-[900px] font-serif text-[38px] font-medium leading-[1.12] tracking-[-0.035em] sm:text-[52px] lg:text-[64px]">
          Every story deserves<span className="block text-[#AD5528]">to be heard.</span>
        </h1>
        <p className="mx-auto mt-5 max-w-[620px] text-base leading-relaxed text-[#53647C] sm:text-lg">We help authors turn their ideas into books that connect with readers.</p>
        <p className="mt-4 text-sm text-[#53647C]">Jaipur, India</p>
      </section>

      <section aria-labelledby="about-story" className="border-t border-[#E2E6EC] py-12 sm:py-16 lg:py-20">
        <div className={container + ' grid items-center gap-8 lg:grid-cols-2 lg:gap-16'}>
          <div>
            <h2 id="about-story" className={heading}>Stories matter.</h2>
            <div className="mt-5 space-y-4 text-[15px] leading-[1.8] text-[#53647C] sm:text-base">
              <p>Astralink Publishing is an Indian self-publishing house based in Jaipur, Rajasthan. We work with writers, poets, educators and researchers to bring their manuscripts to life in paperback and digital editions.</p>
              <p>From manuscript preparation and book design to proof approval and distribution, we help make the publishing journey simpler, while respecting the author's voice.</p>
            </div>
          </div>
          <div className="relative overflow-hidden rounded-[20px] bg-[#F5F7FA]">
            <img src="/assets/aistudio/astralink-book-design-studio.avif" alt="Book designer reviewing a cover and interior typography layout in the studio" loading="lazy" decoding="async" className="aspect-[4/3] w-full object-cover object-center" />
          </div>
        </div>
      </section>

      <section aria-labelledby="about-principles" className="bg-[#F7F9FC] py-12 sm:py-16 lg:py-20">
        <div className={container}>
          <h2 id="about-principles" className={heading + ' text-center'}>What we believe</h2>
          <div className="mt-9 grid gap-8 sm:grid-cols-3 sm:gap-6 lg:mt-12 lg:gap-10">
            {principles.map(principle => (
              <article key={principle.icon} className="flex items-start gap-4 sm:flex-col sm:items-center sm:text-center">
                <AstralIcon name={principle.icon} size={40} />
                <div>
                  <h3 className="font-sans text-lg font-semibold">{principle.title}</h3>
                  <p className="mt-2 text-[15px] leading-relaxed text-[#53647C]">{principle.description}</p>
                </div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="about-services" className="py-12 sm:py-16 lg:py-20">
        <div className={container}>
          <h2 id="about-services" className={heading}>What we do</h2>
          <p className="mt-3 max-w-[620px] text-[15px] leading-relaxed text-[#53647C] sm:text-base">Publishing services for your manuscript, from design to distribution. Inclusions depend on your selected plan.</p>
          <div className="mt-7 grid gap-x-10 sm:grid-cols-2 lg:mt-10">
            {PUBLISHING_SERVICES.map(service => (
              <article key={service.index} className="flex items-start gap-4 border-t border-[#E2E6EC] py-5 sm:py-6">
                <AstralIcon name={SERVICE_ICON_MAP[service.index] ?? 'publish-book'} size={34} />
                <div className="min-w-0">
                  <h3 className="font-sans text-base font-semibold">{service.title}</h3>
                  <p className="mt-1.5 text-sm leading-relaxed text-[#53647C]">{serviceCopy[service.index] ?? service.description}</p>
                </div>
              </article>
            ))}
          </div>
          <button type="button" onClick={() => onNavigate('plans')} className={'mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#0A2A66] underline decoration-[#CE6C2F] underline-offset-4 ' + focus}>Explore publishing plans</button>
        </div>
      </section>

      <section aria-labelledby="about-commitment" className="border-y border-[#E2E6EC] py-12 sm:py-16 lg:py-20">
        <div className={container + ' grid gap-8 lg:grid-cols-[1fr_1.2fr] lg:gap-16'}>
          <div>
            <h2 id="about-commitment" className={heading}>Our commitment to authors</h2>
            <p className="mt-4 text-[15px] leading-relaxed text-[#53647C] sm:text-base">A clear process, meaningful creative control and support at every stage covered by your publishing agreement.</p>
          </div>
          <div className="divide-y divide-[#E2E6EC] border-y border-[#E2E6EC]">
            {[
              ['Your copyright', 'You retain copyright and intellectual property rights under our standard publishing terms.'],
              ['Your approval', 'Review the cover and interior proofs before final publication.'],
              ['Your earnings', 'Royalties vary by plan and are calculated on the applicable net profit or net revenue.'],
            ].map(([title, description]) => (
              <div key={title} className="py-4">
                <h3 className="font-sans text-base font-semibold">{title}</h3>
                <p className="mt-1.5 text-sm leading-relaxed text-[#53647C]">{description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section aria-labelledby="about-authors" className="py-12 sm:py-16 lg:py-20">
        <div className={container}>
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div>
              <h2 id="about-authors" className={heading}>Our authors</h2>
              <p className="mt-3 text-[15px] leading-relaxed text-[#53647C]">Discover the voices and books behind Astralink.</p>
            </div>
            <button type="button" onClick={() => onNavigate('authors')} className={secondary}>Meet our authors</button>
          </div>
          {books.length > 0 && (
            <div className="mt-8 grid grid-cols-2 gap-5 sm:grid-cols-3 sm:gap-8">
              {books.map(book => <PublishedBook key={book.id} book={book} />)}
            </div>
          )}
        </div>
      </section>

      <section aria-labelledby="about-next" className="border-t border-[#E2E6EC] bg-[#F7F9FC] px-5 py-12 text-center sm:py-16 lg:py-20">
        <p className="text-sm font-medium text-[#53647C]">Connecting stories, knowledge and possibilities.</p>
        <h2 id="about-next" className={heading + ' mx-auto mt-3 max-w-[700px]'}>Your next chapter starts here.</h2>
        <p className="mx-auto mt-3 max-w-[500px] text-[15px] leading-relaxed text-[#53647C]">Tell us about your manuscript and explore the right path to publication.</p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <button type="button" onClick={() => onNavigate('publish')} className={primary}>Publish with us</button>
          <button type="button" onClick={() => onNavigate('contact')} className={secondary}>Contact us</button>
        </div>
      </section>
    </div>
  );
};
