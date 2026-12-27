import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, ArrowUpRight, Check, ChevronDown, ChevronLeft, ChevronRight, FlaskConical, X } from 'lucide-react';
import { AstralIcon, SERVICE_ICON_MAP } from '../icons';
import { ENABLE_PUBLIC_ZERO_TEST_PLAN, PUBLIC_ZERO_TEST_PLAN, PUBLISHING_SERVICES, type PageId, type PublishingPlan } from '../../data/publishingData';
import { PUBLISHING_JOURNEY_STAGES } from '../../data/publishingJourney';
import { PlanCategoryTabs } from '../plans/PlanCategoryTabs';
import { PlanPackageIcon } from '../plans/PlanPackageIcon';
import { filterPlansBySeries, resolvePlansCatalogNotice, type UsePublishingPlansResult } from '../../hooks/usePublishingPlans';
import { authorImage, authorReview, loadAuthorCatalogue } from '../../lib/authorCatalogue';
import type { PublicBookRecord } from '../../lib/authorCatalogue/publicCatalogueProjection';
import { cardSizes } from '../../lib/authorCatalogue/responsiveImages';
import { MONEY_BACK_TITLE, MONEY_BACK_COPY } from '../../lib/refundPolicy';
import portfolio from '../../data/homePortfolio.json';
import availability from '../../data/homePortfolioAssets.json';
import { MoneyBackGuaranteeStamp } from './MoneyBackGuaranteeStamp';

type NavigateProps = { onNavigate: (page: PageId) => void };
const container = 'mx-auto max-w-[1200px] px-5 sm:px-8 lg:px-10';
const heading = 'font-serif text-[30px] font-semibold leading-tight tracking-[-0.025em] text-astral-navy sm:text-[38px]';
const link = 'inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-semibold text-astral-navy underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-astral-navy focus-visible:outline-offset-4';
const serviceCopy: Record<string, string> = {
  '01': 'Original covers designed around your story and genre.',
  '02': 'Readable typography and carefully composed pages.',
  '03': 'Official ISBN and barcode allocation where included.',
  '04': 'Digital editions prepared for compatible reading devices.',
  '05': 'Paperback production and digital book preparation.',
  '06': 'Distribution through the channels included in your plan.',
};

export function HomeServices({ onNavigate }: NavigateProps) {
  return (
    <section id="capabilities" aria-labelledby="home-services-heading" className="bg-astral-paper py-12 sm:py-16 lg:py-20">
      <div className={container}>
        <header className="mx-auto max-w-2xl text-center">
          <h2 id="home-services-heading" className={heading}>Everything your book needs.</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-astral-slate">Publishing, thoughtfully handled.</p>
        </header>
        <div className="mt-9 grid grid-cols-1 gap-x-10 gap-y-7 sm:grid-cols-2 lg:grid-cols-3">
          {PUBLISHING_SERVICES.slice(0, 6).map(service => (
            <article key={service.index} className="min-w-0 border-t border-astral-ice pt-5">
              <AstralIcon name={SERVICE_ICON_MAP[service.index] ?? 'publish-book'} size={38} />
              <h3 className="mt-3 font-sans text-base font-semibold leading-snug text-astral-navy">{service.title}</h3>
              <p className="mt-2 text-sm leading-relaxed text-astral-slate">{serviceCopy[service.index] ?? service.description}</p>
            </article>
          ))}
        </div>
        <div className="mt-7 flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs text-astral-slate">Services depend on your selected publishing plan.</p>
          <button type="button" onClick={() => onNavigate('about')} className={link}>About Astralink <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></button>
        </div>
      </div>
    </section>
  );
}

export function HomeJourney({ onNavigate }: NavigateProps) {
  return (
    <section id="process" aria-labelledby="home-process-heading" className="bg-astral-ice py-12 sm:py-16 lg:py-20">
      <div className={container}>
        <header className="mx-auto max-w-2xl text-center">
          <h2 id="home-process-heading" className={heading}>From manuscript to bookshelf.</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-astral-slate">Your publishing journey in three stages.</p>
        </header>
        <ol className="mx-auto mt-8 grid max-w-[1000px] gap-0 lg:grid-cols-3 lg:divide-x lg:divide-astral-slate/20">
          {PUBLISHING_JOURNEY_STAGES.map((stage, i) => (
            <li key={stage.id} className="flex min-w-0 items-start gap-4 border-b border-astral-slate/20 py-6 last:border-b-0 lg:flex-col lg:items-start lg:border-b-0 lg:px-7">
              <div className="flex shrink-0 items-center gap-3">
                <span className="font-numeric text-2xl font-semibold text-astral-navy">{String(i + 1).padStart(2, '0')}</span>
                <AstralIcon name={stage.icon} size={42} />
              </div>
              <div className="min-w-0">
                <h3 className="font-serif text-xl font-semibold leading-tight text-astral-navy">{stage.title}</h3>
                <p className="mt-2 text-sm leading-relaxed text-astral-slate">{stage.description}</p>
              </div>
            </li>
          ))}
        </ol>
        <div className="mt-6 text-center"><button type="button" className={link} onClick={() => onNavigate('process')}>Explore our publishing process <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></button></div>
      </div>
    </section>
  );
}

export function selectHomeBooks(books: PublicBookRecord[]): PublicBookRecord[] {
  return books.filter(book => Boolean(authorImage(book.cover))).slice(0, 3);
}

type HomeBook = { id: string; title: string; authorName: string; cover: string; srcSet?: string };
const localCover = (id: string, width: number) => '/assets/home-portfolio/' + id + '-' + width + '.webp';
export function legacyHomeBooks(): HomeBook[] {
  const ready = new Set<string>(availability.books);
  return portfolio.books.filter(book => book.publicSource || ready.has(book.id)).map(book => ({
    id: book.id, title: book.title, authorName: book.authorName,
    cover: ready.has(book.id) ? localCover(book.id, 640) : '',
    srcSet: ready.has(book.id) ? localCover(book.id, 320) + ' 320w, ' + localCover(book.id, 640) + ' 640w' : undefined,
  }));
}

// Compositor-friendly book marquee. Keep native scroll for manual browsing,
// but use fractional-pixel transforms for continuous motion (14 CSS px/s).
function BooksMarquee({ label, children }: { label: string; children: React.ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const moveRef = useRef<((direction: number) => void) | null>(null);
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const node = rail.current;
    const strip = track.current;
    const group = first.current;
    if (!node || !strip || !group || reduced) return;
    let period = 0;
    let viewportWidth = 0;
    let phase = node.scrollLeft;
    let visible = false;
    let hovered = node.matches(':hover') && window.matchMedia('(hover: hover)').matches;
    let focused = node.matches(':focus-visible');
    let dragging = false;
    let manual = false;
    let timer = 0;
    let frame = 0;
    let last = 0;
    let speed = 0;
    const wrap = (value: number) => period > 0 ? ((value % period) + period) % period : 0;
    const canLoop = () => period > viewportWidth;
    const render = () => {
      strip.style.transform = 'translate3d(' + (-phase) + 'px,0,0)';
    };
    const stop = () => {
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    };
    const tick = (now: number) => {
      frame = 0;
      if (!visible || document.hidden || manual || !canLoop()) {
        stop();
        return;
      }
      const delta = last ? Math.min(now - last, 50) : 0;
      last = now;
      const target = hovered || focused ? 0 : 14;
      // Smooth start/stop, independent of refresh rate.
      const blend = 1 - Math.exp(-delta / 120);
      speed += (target - speed) * blend;
      if (target === 0 && speed < 0.05) speed = 0;
      phase = wrap(phase + speed * delta / 1000);
      render();
      if (target || speed) frame = requestAnimationFrame(tick);
      else last = 0;
    };
    const sync = () => {
      if (!visible || document.hidden || manual || !canLoop()) {
        stop();
        return;
      }
      if (!frame && ((!hovered && !focused) || speed > 0)) {
        frame = requestAnimationFrame(tick);
      }
    };
    // Read layout only on resize/content changes, never on each frame.
    const measure = () => {
      const next = group.getBoundingClientRect().width;
      viewportWidth = node.clientWidth;
      period = next;
      if (!manual) {
        phase = wrap(phase);
        if (!canLoop()) phase = 0;
        render();
      }
      sync();
    };
    const beginManual = () => {
      window.clearTimeout(timer);
      if (manual) return;
      manual = true;
      stop();
      speed = 0;
      // Atomically hand off the visible position to the native scroll container.
      strip.style.transform = 'none';
      node.scrollLeft = phase;
    };
    const endManual = () => {
      if (!manual || dragging || focused) return;
      window.clearTimeout(timer);
      if (!canLoop()) { manual = false; return; }
      phase = wrap(node.scrollLeft);
      node.scrollLeft = 0;
      manual = false;
      render();
      sync();
    };
    const resumeLater = () => {
      window.clearTimeout(timer);
      if (!dragging && !focused) timer = window.setTimeout(endManual, 500);
    };
    const onEnter = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovered = true;
      sync();
    };
    const onLeave = (event: PointerEvent) => {
      if (event.pointerType === 'touch') return;
      hovered = false;
      sync();
    };
    const onDown = () => {
      dragging = true;
      beginManual();
    };
    const onUp = () => {
      if (!dragging) return;
      dragging = false;
      resumeLater();
    };
    const onWheel = (event: WheelEvent) => {
      if (!event.deltaX && !event.shiftKey) return;
      beginManual();
      resumeLater();
    };
    const onFocus = () => {
      focused = node.matches(':focus-visible');
      if (focused) beginManual();
    };
    const onKey = (event: KeyboardEvent) => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End', 'PageUp', 'PageDown'].includes(event.key)) return;
      focused = true;
      beginManual();
    };
    const onBlur = (event: FocusEvent) => {
      if (event.relatedTarget instanceof Node && node.contains(event.relatedTarget)) return;
      focused = false;
      resumeLater();
    };
    const onScroll = () => {
      if (manual) resumeLater();
      else if (canLoop() && node.scrollLeft !== 0) {
        // A browser-initiated native scroll (e.g. scrollbar or assistive tech).
        phase = wrap(phase + node.scrollLeft);
        node.scrollLeft = 0;
        render();
      }
    };
    moveRef.current = direction => {
      beginManual();
      const delta = direction * node.clientWidth * 0.72;
      if (canLoop() && direction < 0 && node.scrollLeft + delta < 0) {
        node.scrollLeft += period;
      } else if (canLoop() && direction > 0 && node.scrollLeft + delta > node.scrollWidth - node.clientWidth && node.scrollLeft >= period) {
        node.scrollLeft -= period;
      }
      node.scrollBy({ left: delta, behavior: 'smooth' });
      resumeLater();
    };
    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      sync();
    }, { threshold: 0.05 });
    observer.observe(node);
    const resize = new ResizeObserver(measure);
    resize.observe(node);
    resize.observe(group);
    measure();
    if (canLoop()) node.scrollLeft = 0;
    node.addEventListener('keydown', onKey);
    node.addEventListener('pointerenter', onEnter);
    node.addEventListener('pointerleave', onLeave);
    node.addEventListener('pointerdown', onDown, { passive: true });
    window.addEventListener('pointerup', onUp, { passive: true });
    window.addEventListener('pointercancel', onUp, { passive: true });
    node.addEventListener('wheel', onWheel, { passive: true });
    node.addEventListener('focusin', onFocus);
    node.addEventListener('focusout', onBlur);
    node.addEventListener('scroll', onScroll, { passive: true });
    document.addEventListener('visibilitychange', sync);
    return () => {
      stop();
      window.clearTimeout(timer);
      moveRef.current = null;
      observer.disconnect();
      resize.disconnect();
      node.removeEventListener('keydown', onKey);
      node.removeEventListener('pointerenter', onEnter);
      node.removeEventListener('pointerleave', onLeave);
      node.removeEventListener('pointerdown', onDown);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      node.removeEventListener('wheel', onWheel);
      node.removeEventListener('focusin', onFocus);
      node.removeEventListener('focusout', onBlur);
      node.removeEventListener('scroll', onScroll);
      document.removeEventListener('visibilitychange', sync);
      strip.style.transform = 'none';
      if (!manual) node.scrollLeft = phase;
    };
  }, [reduced]);

  const move = (direction: number) => {
    if (moveRef.current) { moveRef.current(direction); return; }
    const node = rail.current;
    if (node) node.scrollBy({ left: direction * node.clientWidth * 0.72, behavior: 'instant' });
  };

  const group = 'flex shrink-0 items-start gap-6 pr-6 sm:gap-8 sm:pr-8';
  return (
    <div className="mt-6">
      <div className="mb-3 flex justify-end gap-2">
        <button type="button" aria-label={'Previous ' + label} onClick={() => move(-1)} className="flex h-10 w-10 items-center justify-center rounded-full border border-astral-ice bg-astral-paper text-astral-navy transition-colors hover:border-astral-navy focus-visible:outline-2 focus-visible:outline-astral-navy cursor-pointer"><ChevronLeft size={18} aria-hidden="true" /></button>
        <button type="button" aria-label={'Next ' + label} onClick={() => move(1)} className="flex h-10 w-10 items-center justify-center rounded-full border border-astral-ice bg-astral-paper text-astral-navy transition-colors hover:border-astral-navy focus-visible:outline-2 focus-visible:outline-astral-navy cursor-pointer"><ChevronRight size={18} aria-hidden="true" /></button>
      </div>
      <div
        ref={rail}
        role="region"
        aria-label={label}
        tabIndex={0}
        className="overflow-x-auto pb-4 focus-visible:outline-2 focus-visible:outline-astral-navy"
        style={reduced ? undefined : { maskImage: 'linear-gradient(to right, transparent, black 1.5%, black 98.5%, transparent)', overflowAnchor: 'none', scrollbarWidth: 'none', scrollBehavior: 'auto' }}
      >
        <div ref={track} className="flex w-max" style={reduced ? undefined : { willChange: 'transform' }} data-books-marquee-track="true">
          <div ref={first} className={group}>{children}</div>
          {!reduced && <div aria-hidden="true" data-books-marquee-clone="true" className={group}>{children}</div>}
        </div>
      </div>
    </div>
  );
}

export function mergeHomeBooks(books: PublicBookRecord[]): HomeBook[] {
  const legacy = legacyHomeBooks();
  const normalize = (title: string) => title.trim().normalize('NFC').toLowerCase();
  const seen = new Set<string>();
  const live = selectHomeBooks(books).flatMap(book => {
    const title = normalize(book.title);
    if (seen.has(title)) return [];
    seen.add(title);
    const local = legacy.find(item => item.id === book.id || normalize(item.title) === title);
    if (local?.cover) {
      seen.add(normalize(local.title));
      return [{ ...local, id: book.id, title: book.title, authorName: book.authorName }];
    }
    const variants = book.coverVariants?.flatMap(variant => {
      const url = authorImage(variant.url);
      return url ? [url + ' ' + variant.width + 'w'] : [];
    });
    return [{ id: book.id, title: book.title, authorName: book.authorName, cover: authorImage(book.cover), srcSet: variants?.length ? variants.join(', ') : undefined }];
  });
  return [...live, ...legacy.filter(book => !seen.has(normalize(book.title)) && !live.some(item => item.id === book.id))];
}

function BookPreview({ book }: { book: HomeBook }) {
  const [failed, setFailed] = useState(false);
  return (
    <article className="group w-[46vw] max-w-[200px] shrink-0 sm:w-[30vw] sm:max-w-[244px] lg:w-[258px] lg:max-w-none">
      <div className="relative flex aspect-[4/5] items-center justify-center rounded-xl bg-astral-paper/75 p-4 sm:p-5">
        {/* Grounded studio shadow resting beneath the book without touching the cover */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2.5 left-1/2 h-3 w-[64%] -translate-x-1/2 rounded-full bg-astral-midnight/16 blur-[6px] transition-all duration-300 group-hover:w-[58%] group-hover:bg-astral-midnight/12 motion-reduce:transition-none"
        />
        {!failed && book.cover ? (
          <div className="relative inline-flex h-full max-w-full items-center transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:-translate-y-1.5 motion-reduce:transition-none">
            {/* Subtle paperback page edges peeking gently along the right side only (0px overlap with cover art) */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute top-[3px] bottom-[3px] -right-[4px] w-[4px] rounded-r-[1.5px] border-y border-r border-[#DED6C7] bg-[repeating-linear-gradient(90deg,#FAF7F0_0px,#FAF7F0_1px,#E4DDD0_1px,#E4DDD0_2px)] shadow-[2px_3px_5px_rgba(13,27,51,0.08)]"
            />
            {/* Untouched full-size cover image: zero cropping, zero corner clipping, zero overlays */}
            <img
              src={book.cover}
              srcSet={book.srcSet}
              sizes={cardSizes}
              alt={'Cover of ' + book.title}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              onError={() => setFailed(true)}
              className="relative z-10 block h-full w-auto max-w-full object-contain shadow-[0_14px_24px_-8px_rgba(13,27,51,0.26),0_4px_10px_-3px_rgba(13,27,51,0.13)]"
            />
          </div>
        ) : (
          <AstralIcon name="paperback-ebook" size={56} />
        )}
      </div>
      <h3 className="mt-3 break-words font-sans text-[15px] font-semibold leading-snug text-astral-navy">{book.title}</h3>
      <p className="mt-1 break-words text-sm text-astral-slate">{book.authorName}</p>
    </article>
  );
}

export function HomePublishedBooks({ onNavigate }: NavigateProps) {
  const [books, setBooks] = useState<HomeBook[]>(legacyHomeBooks);
  useEffect(() => {
    // Never display the development review/sample catalogue on the publishing home.
    if (authorReview) return;
    const controller = new AbortController();
    loadAuthorCatalogue(controller.signal).then(catalogue => {
      if (!controller.signal.aborted) {
        setBooks(mergeHomeBooks(catalogue.books));
      }
    }).catch(() => {
      // Preserve the restored editorial portfolio if the live catalogue is unavailable.
    });
    return () => controller.abort();
  }, []);
  return (
    <section id="published-books" aria-labelledby="home-books-heading" className="bg-astral-ivory py-12 sm:py-16 lg:py-20">
      <div className={container}>
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="home-books-heading" className={heading}>Our Published Books</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-astral-slate">Explore selected titles from the Astralink collection.</p>
          </div>
          <button type="button" className={link} onClick={() => onNavigate('authors')}>Explore our authors <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></button>
        </header>
        {books.length > 0 && (
          <BooksMarquee label="published books">
            {books.map(book => <BookPreview key={book.id + ':' + book.cover} book={book} />)}
          </BooksMarquee>
        )}
      </div>
    </section>
  );
}

// Continuous author marquee: stays in motion and gently pauses only while hovering an author's bottom name block.
function TestimonialMarquee({ children }: { children: React.ReactNode }) {
  const rail = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLDivElement>(null);
  const copy = useRef<HTMLDivElement>(null);
  const [reduced, setReduced] = useState(true);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setReduced(media.matches);
    sync();
    media.addEventListener('change', sync);
    return () => media.removeEventListener('change', sync);
  }, []);

  useEffect(() => {
    const node = rail.current;
    if (!node || reduced || !first.current || !copy.current) return;
    let visible = false;
    let hoveringAuthor = Boolean(node.querySelector('[data-author-pause-zone]:hover')) && window.matchMedia('(hover: hover)').matches;
    let touchDragging = false;
    let touchResumeTimer = 0;
    let frame = 0;
    let last = 0;
    let carry = 0;
    let speedFactor = hoveringAuthor ? 0 : 1;

    const stop = () => {
      cancelAnimationFrame(frame);
      frame = 0;
      last = 0;
    };

    const tick = (now: number) => {
      const delta = last ? Math.min(now - last, 50) : 16;
      last = now;
      const target = hoveringAuthor || touchDragging ? 0 : 1;
      const easeStep = delta * 0.008;
      if (speedFactor < target) speedFactor = Math.min(target, speedFactor + easeStep);
      else if (speedFactor > target) speedFactor = Math.max(target, speedFactor - easeStep);

      const period = copy.current && first.current
        ? copy.current.getBoundingClientRect().left - first.current.getBoundingClientRect().left
        : 0;
      if (period > 0 && speedFactor > 0) {
        carry += delta * 0.026 * speedFactor;
        const step = Math.floor(carry);
        carry -= step;
        if (step || node.scrollLeft >= period) {
          node.scrollLeft = (node.scrollLeft + step) % period;
        }
      }

      if (visible && !document.hidden && (target > 0 || speedFactor > 0.001)) {
        frame = requestAnimationFrame(tick);
      } else {
        frame = 0;
        last = 0;
      }
    };

    const sync = () => {
      const shouldAnimate = visible && !document.hidden && (!hoveringAuthor && !touchDragging || speedFactor > 0.001);
      if (shouldAnimate) {
        if (!frame) frame = requestAnimationFrame(tick);
      } else if (!visible || document.hidden) {
        stop();
      }
    };

    const observer = new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      sync();
    }, { threshold: 0.05 });
    observer.observe(node);

    const onPointerOver = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const inZone = Boolean((e.target as Element | null)?.closest('[data-author-pause-zone]'));
      if (inZone !== hoveringAuthor) {
        hoveringAuthor = inZone;
        sync();
      }
    };
    const onPointerOut = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      const nextInZone = Boolean((e.relatedTarget as Element | null)?.closest('[data-author-pause-zone]'));
      if (nextInZone !== hoveringAuthor) {
        hoveringAuthor = nextInZone;
        sync();
      }
    };
    const onPointerLeave = () => {
      if (hoveringAuthor) {
        hoveringAuthor = false;
        sync();
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      window.clearTimeout(touchResumeTimer);
      touchDragging = true;
      sync();
    };
    const onTouchRelease = (e: PointerEvent) => {
      if (e.pointerType !== 'touch') return;
      window.clearTimeout(touchResumeTimer);
      touchResumeTimer = window.setTimeout(() => {
        touchDragging = false;
        sync();
      }, 600);
    };

    node.addEventListener('pointerover', onPointerOver);
    node.addEventListener('pointerout', onPointerOut);
    node.addEventListener('pointerleave', onPointerLeave);
    node.addEventListener('pointerdown', onPointerDown, { passive: true });
    node.addEventListener('pointerup', onTouchRelease, { passive: true });
    node.addEventListener('pointercancel', onTouchRelease, { passive: true });
    document.addEventListener('visibilitychange', sync);

    return () => {
      stop();
      window.clearTimeout(touchResumeTimer);
      observer.disconnect();
      node.removeEventListener('pointerover', onPointerOver);
      node.removeEventListener('pointerout', onPointerOut);
      node.removeEventListener('pointerleave', onPointerLeave);
      node.removeEventListener('pointerdown', onPointerDown);
      node.removeEventListener('pointerup', onTouchRelease);
      node.removeEventListener('pointercancel', onTouchRelease);
      document.removeEventListener('visibilitychange', sync);
    };
  }, [reduced]);

  const group = 'flex shrink-0 items-stretch gap-5 pr-5 w-[calc(616%+140px)] sm:w-[calc(336%+140px)] lg:w-[calc(217%+140px)] [&>figure]:flex-1 [&>figure]:min-w-0';
  return (
    <div className="mt-7">
      <div
        ref={rail}
        role="region"
        aria-label="author testimonials"
        tabIndex={0}
        className="flex overflow-x-auto pb-4 focus-visible:outline-2 focus-visible:outline-astral-navy"
        style={reduced ? undefined : { maskImage: 'linear-gradient(to right, transparent, black 1.5%, black 98.5%, transparent)' }}
      >
        <div ref={first} className={group}>{children}</div>
        {!reduced && <div ref={copy} aria-hidden="true" data-marquee-clone="true" className={group}>{children}</div>}
      </div>
    </div>
  );
}

export function HomeTestimonials({ onNavigate }: NavigateProps) {
  const ready = new Set<string>(availability.authors);
  return (
    <section id="home-testimonials" aria-labelledby="home-testimonials-heading" className="bg-astral-paper py-12 sm:py-16 lg:py-20">
      <div className={container}>
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <h2 id="home-testimonials-heading" className={heading}>From Our Authors</h2>
            <p className="mt-3 text-[15px] leading-relaxed text-astral-slate">Reflections on publishing with Astralink.</p>
          </div>
          <button type="button" className={link} onClick={() => onNavigate('authors')}>Meet our authors <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></button>
        </header>
        <TestimonialMarquee>
          {portfolio.authors.map(author => (
            <figure key={author.id} className="flex min-w-0 snap-start flex-col justify-between rounded-xl border border-astral-ice bg-astral-ivory p-6">
              <blockquote className="text-sm leading-relaxed text-astral-slate">
                <span aria-hidden="true" className="mb-2 block font-serif text-3xl leading-none text-astral-copper-ink">“</span>
                {author.quote}
              </blockquote>
              <figcaption
                data-author-pause-zone="true"
                className="mt-5 -mx-2 -mb-2 flex items-center gap-3 rounded-lg border-t border-astral-ice px-2 pt-4 pb-2 transition-colors duration-200 hover:bg-astral-paper/75"
              >
                {ready.has(author.id)
                  ? <img src={'/assets/home-portfolio/author-' + author.id + '.webp'} width={48} height={48} loading="lazy" decoding="async" alt="" className="h-12 w-12 shrink-0 rounded-full object-cover" />
                  : <span aria-hidden="true" className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-astral-ice font-semibold text-astral-navy">{author.initials}</span>}
                <div className="min-w-0">
                  <div className="font-semibold text-astral-navy">{author.name}</div>
                  <div className="mt-1 break-words text-xs text-astral-slate">{author.bookTitle}</div>
                </div>
              </figcaption>
            </figure>
          ))}
        </TestimonialMarquee>
      </div>
    </section>
  );
}

type HomePlansProps = NavigateProps & {
  catalogue: UsePublishingPlansResult;
  onSelectPlan: (planId: string, intent: 'buy' | 'enquire') => void;
};

function HomePlanCard({ plan, onSelectPlan }: { plan: PublishingPlan; onSelectPlan: (planId: string, intent: 'buy' | 'enquire') => void }) {
  const [expanded, setExpanded] = useState(false);
  const primary = plan.features.slice(0, 4);
  const additional = plan.features.slice(4);
  const excluded = plan.excludedFeatures ?? [];
  const detailsId = `home-plan-details-${plan.id}`;
  const dark = Boolean(plan.featured);

  return (
    <article className={`flex min-w-0 flex-col rounded-2xl border p-6 sm:p-7 ${dark ? 'bg-matte-navy border-astral-copper-light/50 text-white' : 'bg-astral-paper border-astral-ice text-astral-navy'}`}>
      <div className="flex items-start justify-between gap-3 min-h-11">
        <PlanPackageIcon planId={plan.id} size={44} tone={dark ? 'dark' : 'light'} />
        {plan.badgeText && (
          <span className={`text-xs font-semibold tracking-wide ${dark ? 'text-astral-copper-light' : 'text-astral-copper-ink'}`}>
            {plan.badgeText}
          </span>
        )}
      </div>

      <h3 className="mt-4 font-serif text-[28px] font-semibold leading-tight tracking-tight">{plan.name}</h3>
      <p className={`mt-1 text-sm leading-relaxed ${dark ? 'text-astral-on-dark-muted' : 'text-astral-slate'}`}>{plan.subtitle}</p>
      <p className={`mt-2 text-xs leading-relaxed ${dark ? 'text-astral-on-dark-muted/90' : 'text-astral-slate'}`}>{plan.bestFor}</p>

      <div className="mt-6">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 font-numeric tabular-nums">
          <span className="text-[34px] font-semibold leading-none tracking-tight">{plan.price}</span>
          {plan.originalPrice && (
            <span className={`text-sm line-through ${dark ? 'text-astral-on-dark-muted' : 'text-astral-slate'}`}>
              {plan.originalPrice}
            </span>
          )}
        </div>
        <p className={`mt-2 text-xs ${dark ? 'text-astral-on-dark-muted' : 'text-astral-slate'}`}>{plan.priceNote}</p>
        {plan.discountLabel && (
          <p className={`mt-1 text-xs font-medium ${dark ? 'text-astral-copper-light' : 'text-astral-copper-ink'}`}>
            {plan.discountLabel}
          </p>
        )}
      </div>

      <div className="mt-5 space-y-1">
        <button
          type="button"
          onClick={() => onSelectPlan(plan.id, 'buy')}
          className={`inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold text-white transition-colors duration-150 motion-reduce:transition-none cursor-pointer ${
            dark
              ? 'bg-astral-copper-ink hover:bg-astral-copper-hover focus-visible:outline-astral-copper-light'
              : 'bg-astral-navy hover:bg-astral-matte-navy focus-visible:outline-astral-navy'
          }`}
        >
          Choose {plan.name} <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => onSelectPlan(plan.id, 'enquire')}
          className={`w-full min-h-11 rounded-xl px-3 py-2 text-sm font-medium transition-colors duration-150 motion-reduce:transition-none cursor-pointer ${
            dark
              ? 'text-astral-on-dark-muted hover:bg-white/10 hover:text-white focus-visible:outline-astral-copper-light'
              : 'text-astral-navy hover:bg-astral-mist focus-visible:outline-astral-navy'
          }`}
        >
          Free enquiry
        </button>
      </div>

      <div className={`mt-5 flex-1 border-t pt-5 ${dark ? 'border-white/15' : 'border-astral-ice'}`}>
        <p className={`mb-4 text-sm font-semibold ${dark ? 'text-astral-copper-light' : 'text-astral-navy'}`}>
          Author royalty: {plan.royalty}
        </p>
        <p className={`mb-3 text-sm font-semibold ${dark ? 'text-white' : 'text-astral-navy'}`}>What's included</p>
        <ul className="space-y-2.5">
          {primary.map(feature => (
            <li key={feature} className={`flex items-start gap-2.5 text-[13.5px] leading-relaxed ${dark ? 'text-astral-on-dark-muted' : 'text-astral-slate'}`}>
              <Check className={`mt-0.5 h-4 w-4 shrink-0 ${dark ? 'text-astral-copper-light' : 'text-astral-copper-ink'}`} aria-hidden="true" />
              <span>{feature}</span>
            </li>
          ))}
        </ul>

        {(additional.length > 0 || excluded.length > 0) && (
          <>
            <div id={detailsId} hidden={!expanded} className="mt-3 space-y-4">
              <ul className="space-y-2.5">
                {additional.map(feature => (
                  <li key={feature} className={`flex items-start gap-2.5 text-[13.5px] leading-relaxed ${dark ? 'text-astral-on-dark-muted' : 'text-astral-slate'}`}>
                    <Check className={`mt-0.5 h-4 w-4 shrink-0 ${dark ? 'text-astral-copper-light' : 'text-astral-copper-ink'}`} aria-hidden="true" />
                    <span>{feature}</span>
                  </li>
                ))}
              </ul>
              {excluded.length > 0 && (
                <div className={`border-t pt-3 ${dark ? 'border-white/15' : 'border-astral-ice'}`}>
                  <p className={`mb-2 text-sm font-semibold ${dark ? 'text-astral-on-dark-muted' : 'text-astral-slate'}`}>Not included</p>
                  <ul className="space-y-2">
                    {excluded.map(feature => (
                      <li key={feature} className={`flex items-start gap-2 text-[13px] ${dark ? 'text-astral-on-dark-muted/80' : 'text-astral-slate'}`}>
                        <X className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                        <span>{feature}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={detailsId}
              onClick={() => setExpanded(value => !value)}
              className={`mt-2 inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium hover:underline cursor-pointer ${
                dark ? 'text-astral-copper-light focus-visible:outline-astral-copper-light' : 'text-astral-navy focus-visible:outline-astral-navy'
              }`}
            >
              {expanded ? 'Show fewer details' : 'View full plan details'}
              <ChevronDown className={`h-4 w-4 transition-transform motion-reduce:transition-none ${expanded ? 'rotate-180' : ''}`} aria-hidden="true" />
            </button>
          </>
        )}
      </div>
    </article>
  );
}

export function HomePlans({ catalogue, onNavigate, onSelectPlan }: HomePlansProps) {
  const [format, setFormat] = useState<'print' | 'ebook'>('print');
  const plans = filterPlansBySeries(catalogue.plans, format);
  const notice = resolvePlansCatalogNotice({ ...catalogue, planCount: catalogue.plans.length });
  return (
    <section id="plans" aria-labelledby="home-plans-heading" className="bg-astral-mist py-12 sm:py-16 lg:py-20">
      <div className={container}>
        <header className="mx-auto mb-6 max-w-2xl text-center">
          <h2 id="home-plans-heading" className={heading}>A plan for every story.</h2>
          <p className="mt-3 text-[15px] leading-relaxed text-astral-slate">Choose paperback and eBook publishing or a digital-only edition.</p>
        </header>
        <PlanCategoryTabs activeView={format} onChangeView={next => setFormat(next === 'ebook' ? 'ebook' : 'print')} />
        {notice && notice.tone !== 'info' && <div role="status" className="mx-auto mb-3 flex max-w-3xl flex-wrap items-center justify-center gap-2 text-center text-xs text-astral-slate"><span>{notice.message}</span>{notice.canRetry && <button type="button" className={link} disabled={catalogue.loading} onClick={() => void catalogue.refresh()}>Retry</button>}</div>}
        <div className={`mx-auto mt-4 grid items-stretch gap-5 ${format === 'print' ? 'md:grid-cols-2 lg:grid-cols-3' : 'max-w-[820px] md:grid-cols-2'}`}>
          {plans.map(plan => (
            <HomePlanCard key={plan.id} plan={plan} onSelectPlan={onSelectPlan} />
          ))}
        </div>
        {!plans.length && <p className="mt-4 text-center text-sm text-astral-slate">No plans are currently listed for this format.</p>}
        {ENABLE_PUBLIC_ZERO_TEST_PLAN && (
          <div className="mx-auto mt-6 flex max-w-[1040px] flex-col gap-3.5 rounded-2xl border border-[#DCE5F2] bg-white px-5 py-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)] sm:flex-row sm:items-center sm:justify-between sm:px-6">
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-[#E6C5AE] bg-[#FDF5EF] px-2.5 py-0.5 text-[11px] font-semibold text-[#9A4B1E]">
                  <FlaskConical className="h-3.5 w-3.5" aria-hidden="true" />
                  {PUBLIC_ZERO_TEST_PLAN.badgeText}
                </span>
                <span className="font-sans text-base font-semibold text-[#0A2A66]">
                  {PUBLIC_ZERO_TEST_PLAN.name}
                </span>
                <span className="text-base font-bold tabular-nums text-[#0A2A66]">
                  {PUBLIC_ZERO_TEST_PLAN.price}
                </span>
              </div>
              <p className="text-xs text-[#53647C]">
                {PUBLIC_ZERO_TEST_PLAN.features.join(' · ')}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onSelectPlan(PUBLIC_ZERO_TEST_PLAN.id, 'buy')}
              className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-[#0A2A66] px-5 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-[#133575] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#0A2A66] cursor-pointer"
            >
              <span>{PUBLIC_ZERO_TEST_PLAN.ctaLabel}</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        )}
        <div className="mt-7 text-center"><button type="button" className={link} onClick={() => onNavigate('plans')}>Compare all plans and estimate royalties <ArrowUpRight aria-hidden="true" className="h-4 w-4" /></button></div>
      </div>
    </section>
  );
}

const GUARANTEE_ASSURANCES = [
  '15-day cancellation window',
  'Zero hidden deductions',
  'Refunded to original payment method',
] as const;

/** Editorial money-back guarantee strip immediately following publishing plans. */
export function HomeMoneyBackGuarantee({ onNavigate }: NavigateProps) {
  return (
    <section id="money-back-guarantee" aria-labelledby="home-guarantee-heading" className="border-y border-astral-ivory-divider bg-astral-ivory py-10 sm:py-14">
      <div className={container}>
        <div className="mx-auto max-w-[1040px] overflow-hidden rounded-2xl border border-astral-ivory-divider bg-astral-paper shadow-[0_14px_38px_-22px_rgba(10,42,102,0.16)]">
          <div aria-hidden="true" className="h-[2px] w-full bg-gradient-to-r from-transparent via-astral-copper/60 to-transparent" />
          <div className="grid grid-cols-1 items-center gap-6 px-6 py-7 sm:px-10 sm:py-9 lg:grid-cols-[204px_1fr] lg:gap-10">
            <div className="flex items-center justify-center rounded-xl bg-[radial-gradient(circle,rgba(244,221,197,0.48)_0%,rgba(248,246,241,0.55)_58%,transparent_80%)] py-2">
              <MoneyBackGuaranteeStamp
                label="100% Money-Back Guarantee — 15 Days"
                className="h-auto w-[144px] drop-shadow-[0_12px_22px_rgba(13,27,51,0.16)] sm:w-[158px] lg:w-[172px]"
              />
            </div>

            <div className="min-w-0 text-center lg:text-left">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-astral-copper-ink">
                Risk-Free Publishing Promise
              </p>
              <h2 id="home-guarantee-heading" className="mt-2 font-serif text-[26px] font-semibold leading-[1.15] tracking-[-0.02em] text-astral-navy sm:text-[32px]">
                {MONEY_BACK_TITLE}
              </h2>
              <p className="mx-auto mt-2.5 max-w-[62ch] text-[15px] leading-relaxed text-astral-slate lg:mx-0">
                {MONEY_BACK_COPY}
              </p>

              <ul className="mt-5 flex flex-wrap items-center justify-center gap-x-6 gap-y-2.5 border-t border-astral-ivory-divider pt-4 text-[13px] font-medium text-astral-navy lg:justify-start">
                {GUARANTEE_ASSURANCES.map(item => (
                  <li key={item} className="inline-flex items-center gap-2">
                    <Check className="h-4 w-4 shrink-0 text-astral-copper-ink" aria-hidden="true" />
                    <span>{item}</span>
                  </li>
                ))}
              </ul>

              <div className="mt-3 flex justify-center lg:justify-start">
                <a
                  href="/terms"
                  onClick={event => {
                    if (!event.defaultPrevented && event.button === 0 && !event.ctrlKey && !event.metaKey && !event.shiftKey && !event.altKey) {
                      event.preventDefault();
                      onNavigate('terms');
                    }
                  }}
                  className={link}
                >
                  Read our refund policy <ArrowUpRight aria-hidden="true" className="h-4 w-4" />
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
