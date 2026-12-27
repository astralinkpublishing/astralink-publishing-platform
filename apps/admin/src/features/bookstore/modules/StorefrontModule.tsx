import { useState } from 'react';
import {
  AlertCircle,
  Edit3,
  LayoutTemplate,
  Monitor,
  Plus,
  Smartphone,
  Trash2,
} from 'lucide-react';
import {
  Button as DsButton,
  Dialog as DsDialog,
  Input as DsInput,
  PageHeader as DsPageHeader,
  Section as DsSection,
  Select as DsSelect,
  Status as DsStatus,
  Tabs as DsTabs,
} from '../../../design-system';
import { MAX_HOMEPAGE_FLYERS } from '../syntheticData';
import { formatInr, getPermissionsForRole } from '../bookstoreStore';
import { BookCoverArt } from '../components/BookCoverArt';
import type {
  ActionResult,
  BookstoreState,
  CoverPalette,
  EditorialSection,
  HomepageFlyer,
  StorefrontBanner,
} from '../types';

const flyerBg: Record<CoverPalette, string> = {
  navy: '#0A2A66',
  copper: '#AD5528',
  slate: '#2A3A52',
  forest: '#1D4639',
  plum: '#4A294E',
  sand: '#EFE6D8',
};

export default function StorefrontModule({
  state,
  loading,
  onSaveFlyer,
  onRemoveFlyer,
  onUpdateMerchandising,
}: {
  state: BookstoreState;
  loading: boolean;
  onSaveFlyer: (flyer: Omit<HomepageFlyer, 'id'> & { id?: string }) => ActionResult<HomepageFlyer>;
  onRemoveFlyer: (flyerId: string) => ActionResult;
  onUpdateMerchandising: (
    patch: Partial<{
      featuredBookIds: string[];
      newArrivalBookIds: string[];
      bestsellerBookIds: string[];
      curatedCollectionIds: string[];
      editorialSections: EditorialSection[];
      banners: StorefrontBanner[];
    }>,
    summary: string,
  ) => ActionResult;
}) {
  const perms = getPermissionsForRole(state.role);
  const [previewViewport, setPreviewViewport] = useState<'desktop' | 'mobile'>('desktop');

  // Flyer modal
  const [flyerOpen, setFlyerOpen] = useState(false);
  const [flyerId, setFlyerId] = useState<string | undefined>(undefined);
  const [flyerKicker, setFlyerKicker] = useState('FEATURED RELEASE');
  const [flyerTitle, setFlyerTitle] = useState('');
  const [flyerSubtitle, setFlyerSubtitle] = useState('');
  const [flyerCta, setFlyerCta] = useState('Explore Collection');
  const [flyerTarget, setFlyerTarget] = useState('/collections/editors-winter-picks');
  const [flyerPalette, setFlyerPalette] = useState<CoverPalette>('navy');
  const [flyerActive, setFlyerActive] = useState(true);
  const [flyerErr, setFlyerErr] = useState('');

  // Banner modal
  const [bannerOpen, setBannerOpen] = useState(false);
  const [bannerMsg, setBannerMsg] = useState('');
  const [bannerCta, setBannerCta] = useState('Explore');
  const [bannerPath, setBannerPath] = useState('/catalogue');
  const [bannerTone, setBannerTone] = useState<'navy' | 'copper' | 'neutral'>('navy');

  const flyerCount = state.storefront.flyers.length;
  const atFlyerLimit = flyerCount >= MAX_HOMEPAGE_FLYERS;

  const openFlyerModal = (flyer?: HomepageFlyer) => {
    setFlyerId(flyer?.id);
    setFlyerKicker(flyer?.kicker ?? 'FEATURED RELEASE');
    setFlyerTitle(flyer?.title ?? '');
    setFlyerSubtitle(flyer?.subtitle ?? '');
    setFlyerCta(flyer?.ctaLabel ?? 'Shop Now');
    setFlyerTarget(flyer?.targetSlug ?? '/catalogue');
    setFlyerPalette(flyer?.palette ?? 'navy');
    setFlyerActive(flyer?.active ?? true);
    setFlyerErr('');
    setFlyerOpen(true);
  };

  const submitFlyer = () => {
    const res = onSaveFlyer({
      id: flyerId,
      kicker: flyerKicker,
      title: flyerTitle,
      subtitle: flyerSubtitle,
      ctaLabel: flyerCta,
      targetSlug: flyerTarget,
      palette: flyerPalette,
      active: flyerActive,
      order: flyerId
        ? state.storefront.flyers.find((f) => f.id === flyerId)?.order ?? 1
        : state.storefront.flyers.length + 1,
    });
    if (!res.ok) {
      setFlyerErr(res.message);
      return;
    }
    setFlyerOpen(false);
  };

  const toggleIdInShelf = (
    key: 'featuredBookIds' | 'newArrivalBookIds' | 'bestsellerBookIds' | 'curatedCollectionIds',
    id: string,
    label: string,
  ) => {
    const current = state.storefront[key];
    const next = current.includes(id) ? current.filter((x) => x !== id) : [...current, id];
    onUpdateMerchandising({ [key]: next }, `Updated ${label} shelf (${next.length} items).`);
  };

  const addBanner = () => {
    if (!bannerMsg.trim()) return;
    const next: StorefrontBanner[] = [
      ...state.storefront.banners,
      {
        id: `SYN-BAN-${Date.now().toString(36).toUpperCase()}`,
        message: bannerMsg.trim(),
        ctaText: bannerCta.trim() || 'View',
        targetPath: bannerPath.trim() || '/catalogue',
        tone: bannerTone,
        active: true,
      },
    ];
    onUpdateMerchandising({ banners: next }, 'Added storefront announcement banner.');
    setBannerOpen(false);
    setBannerMsg('');
  };

  const toggleBanner = (id: string) => {
    const next = state.storefront.banners.map((b) =>
      b.id === id ? { ...b, active: !b.active } : b,
    );
    onUpdateMerchandising({ banners: next }, 'Updated announcement banner visibility.');
  };

  const toggleEditorial = (id: string) => {
    const next = state.storefront.editorialSections.map((s) =>
      s.id === id ? { ...s, visible: !s.visible } : s,
    );
    onUpdateMerchandising({ editorialSections: next }, 'Updated editorial section visibility.');
  };

  const activeBanners = state.storefront.banners.filter((b) => b.active);
  const activeFlyers = state.storefront.flyers.filter((f) => f.active).slice(0, MAX_HOMEPAGE_FLYERS);
  const featuredBooks = state.books.filter((b) => state.storefront.featuredBookIds.includes(b.id));
  const bestsellerBooks = state.books.filter((b) => state.storefront.bestsellerBookIds.includes(b.id));

  return (
    <div className="space-y-5">
      <DsPageHeader
        kicker="MERCHANDISING & LAYOUT"
        title="Storefront Management"
        subtitle="Curate homepage flyers (strictly capped at 3), featured shelves, new arrivals, bestsellers, editorial sections, and announcement banners."
        meta={[
          `${flyerCount}/${MAX_HOMEPAGE_FLYERS} homepage flyers`,
          `${state.storefront.featuredBookIds.length} featured books`,
          `${activeBanners.length} active banner(s)`,
        ]}
        primaryAction={
          <DsButton
            variant="primary"
            size="sm"
            disabled={!perms.canManageStorefront || atFlyerLimit}
            leadingIcon={<Plus size={14} />}
            onClick={() => openFlyerModal()}
          >
            {atFlyerLimit ? `Flyer Cap Reached (${MAX_HOMEPAGE_FLYERS}/${MAX_HOMEPAGE_FLYERS})` : 'Add Homepage Flyer'}
          </DsButton>
        }
      />

      <DsTabs
        variant="underline"
        items={[
          {
            value: 'flyers',
            label: 'Homepage Flyers',
            count: flyerCount,
            content: (
              <DsSection
                title={`Homepage Hero Flyers (${flyerCount} / ${MAX_HOMEPAGE_FLYERS} Maximum)`}
                description="Astralink Bookstore enforces a strict maximum of three homepage flyers to preserve visual restraint and fast LCP."
                loading={loading}
                action={
                  atFlyerLimit ? (
                    <DsStatus tone="info" label="3/3 Slots Filled" />
                  ) : (
                    <DsButton
                      size="sm"
                      variant="secondary"
                      disabled={!perms.canManageStorefront}
                      onClick={() => openFlyerModal()}
                    >
                      + Add Slot ({MAX_HOMEPAGE_FLYERS - flyerCount} left)
                    </DsButton>
                  )
                }
              >
                <div className="space-y-4">
                  {atFlyerLimit && (
                    <div className="flex items-center gap-2 rounded-[var(--radius-control)] border border-[var(--ds-info-border)] bg-[var(--ds-info-bg)] px-3.5 py-2 text-[12px] text-[var(--ds-info-text)]">
                      <AlertCircle size={14} className="shrink-0" />
                      <span>
                        Maximum of {MAX_HOMEPAGE_FLYERS} homepage flyers reached. Edit or remove an existing flyer to add a new one.
                      </span>
                    </div>
                  )}

                  <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    {state.storefront.flyers.map((flyer, idx) => (
                      <div
                        key={flyer.id}
                        className="flex flex-col justify-between overflow-hidden rounded-[var(--radius-control-lg)] border border-[var(--ds-border)] bg-[var(--ds-surface)]"
                      >
                        <div
                          className="p-4 text-white"
                          style={{
                            backgroundColor: flyerBg[flyer.palette],
                            color: flyer.palette === 'sand' ? '#1D1D1F' : '#FFFFFF',
                          }}
                        >
                          <div className="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider opacity-85">
                            <span>Slot {idx + 1} · {flyer.kicker}</span>
                            <span>{flyer.active ? 'LIVE' : 'PAUSED'}</span>
                          </div>
                          <h3 className="mt-2 text-[16px] font-bold leading-snug">{flyer.title}</h3>
                          <p className="mt-1 text-[12px] opacity-90">{flyer.subtitle}</p>
                          <p className="mt-3 font-mono text-[11px] opacity-80">
                            CTA: {flyer.ctaLabel} → {flyer.targetSlug}
                          </p>
                        </div>
                        <div className="flex items-center justify-between gap-2 px-3.5 py-2.5">
                          <DsStatus
                            tone={flyer.active ? 'success' : 'neutral'}
                            label={flyer.active ? 'Active' : 'Paused'}
                            inline
                          />
                          <div className="flex gap-1.5">
                            <DsButton
                              size="sm"
                              variant="secondary"
                              disabled={!perms.canManageStorefront}
                              leadingIcon={<Edit3 size={12} />}
                              onClick={() => openFlyerModal(flyer)}
                            >
                              Edit
                            </DsButton>
                            <DsButton
                              size="sm"
                              variant="destructive"
                              disabled={!perms.canManageStorefront}
                              leadingIcon={<Trash2 size={12} />}
                              onClick={() => onRemoveFlyer(flyer.id)}
                            >
                              Remove
                            </DsButton>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              </DsSection>
            ),
          },
          {
            value: 'shelves',
            label: 'Shelves, Editorial & Banners',
            content: (
              <div className="space-y-5">
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
                  {(
                    [
                      {
                        key: 'featuredBookIds' as const,
                        title: 'Featured Books',
                        desc: 'Highlighted above the fold on the Bookstore home.',
                      },
                      {
                        key: 'newArrivalBookIds' as const,
                        title: 'New Arrivals',
                        desc: 'Recently released editions promoted in the arrivals rail.',
                      },
                      {
                        key: 'bestsellerBookIds' as const,
                        title: 'Bestsellers',
                        desc: 'Top-performing print and eBook editions.',
                      },
                    ] as const
                  ).map((shelf) => (
                    <DsSection key={shelf.key} title={shelf.title} description={shelf.desc}>
                      <div className="space-y-1.5">
                        {state.books
                          .filter((b) => b.publicationState !== 'Archived')
                          .map((book) => {
                            const checked = state.storefront[shelf.key].includes(book.id);
                            return (
                              <label
                                key={book.id}
                                className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-[12px] hover:bg-[var(--ds-surface-hover)]"
                              >
                                <span className="flex items-center gap-2 min-w-0">
                                  <input
                                    type="checkbox"
                                    disabled={!perms.canManageStorefront}
                                    checked={checked}
                                    onChange={() => toggleIdInShelf(shelf.key, book.id, shelf.title)}
                                    className="size-4 accent-[var(--ds-navy)]"
                                  />
                                  <span className="truncate font-medium text-[var(--ds-text)]">
                                    {book.title}
                                  </span>
                                </span>
                                <span className="shrink-0 text-[11px] text-[var(--ds-text-muted)]">
                                  {book.publicationState}
                                </span>
                              </label>
                            );
                          })}
                      </div>
                    </DsSection>
                  ))}
                </div>

                <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                  <DsSection
                    title="Curated Collections & Editorial Sections"
                    description="Toggle which editorial spotlights appear on the Bookstore landing page."
                  >
                    <div className="divide-y divide-[var(--ds-border-subtle)]">
                      {state.storefront.editorialSections.map((sec) => (
                        <div
                          key={sec.id}
                          className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div>
                            <p className="text-[13px] font-bold text-[var(--ds-text)]">
                              {sec.heading}
                            </p>
                            <p className="text-[12px] text-[var(--ds-text-muted)]">
                              {sec.summary} · Layout: {sec.layout}
                            </p>
                          </div>
                          <DsButton
                            size="sm"
                            variant="secondary"
                            disabled={!perms.canManageStorefront}
                            onClick={() => toggleEditorial(sec.id)}
                          >
                            {sec.visible ? 'Hide' : 'Show'}
                          </DsButton>
                        </div>
                      ))}
                    </div>
                  </DsSection>

                  <DsSection
                    title="Announcement Banners"
                    description="Top-of-storefront promotional notices."
                    action={
                      <DsButton
                        size="sm"
                        variant="secondary"
                        disabled={!perms.canManageStorefront}
                        onClick={() => setBannerOpen(true)}
                      >
                        + Add Banner
                      </DsButton>
                    }
                  >
                    <div className="divide-y divide-[var(--ds-border-subtle)]">
                      {state.storefront.banners.map((ban) => (
                        <div
                          key={ban.id}
                          className="flex items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-medium text-[var(--ds-text)]">
                              {ban.message}
                            </p>
                            <p className="font-mono text-[11px] text-[var(--ds-text-muted)]">
                              CTA: {ban.ctaText} ({ban.targetPath}) · Tone: {ban.tone}
                            </p>
                          </div>
                          <DsButton
                            size="sm"
                            variant={ban.active ? 'secondary' : 'primary'}
                            disabled={!perms.canManageStorefront}
                            onClick={() => toggleBanner(ban.id)}
                          >
                            {ban.active ? 'Deactivate' : 'Activate'}
                          </DsButton>
                        </div>
                      ))}
                    </div>
                  </DsSection>
                </div>
              </div>
            ),
          },
          {
            value: 'preview',
            label: 'Desktop & Mobile Preview',
            content: (
              <DsSection
                title="Live Storefront Preview"
                description="Interactive desktop and mobile preview reflecting your current flyers, active banners, and curated shelves."
                icon={<LayoutTemplate size={18} />}
                action={
                  <div className="inline-flex rounded-[var(--radius-control)] border border-[var(--ds-border)] bg-[var(--ds-surface)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setPreviewViewport('desktop')}
                      className={
                        'inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold ' +
                        (previewViewport === 'desktop'
                          ? 'bg-[var(--ds-navy)] text-white'
                          : 'text-[var(--ds-slate)]')
                      }
                    >
                      <Monitor size={13} /> Desktop
                    </button>
                    <button
                      type="button"
                      onClick={() => setPreviewViewport('mobile')}
                      className={
                        'inline-flex items-center gap-1.5 rounded-[6px] px-2.5 py-1.5 text-[12px] font-semibold ' +
                        (previewViewport === 'mobile'
                          ? 'bg-[var(--ds-navy)] text-white'
                          : 'text-[var(--ds-slate)]')
                      }
                    >
                      <Smartphone size={13} /> Mobile (390px)
                    </button>
                  </div>
                }
              >
                <div
                  className={
                    'mx-auto overflow-hidden rounded-[var(--radius-panel)] border border-[var(--ds-border-strong)] bg-[var(--ds-canvas)] transition-all ' +
                    (previewViewport === 'mobile' ? 'max-w-[390px]' : 'w-full')
                  }
                >
                  {/* Simulated Announcement Banner */}
                  {activeBanners[0] && (
                    <div
                      className="px-4 py-2 text-center text-[11px] font-semibold text-white"
                      style={{
                        backgroundColor:
                          activeBanners[0].tone === 'copper' ? '#CE6C2F' : '#0A2A66',
                      }}
                    >
                      {activeBanners[0].message} ·{' '}
                      <span className="underline">{activeBanners[0].ctaText}</span>
                    </div>
                  )}

                  {/* Simulated Storefront Navbar */}
                  <div className="flex items-center justify-between border-b border-[var(--ds-border)] bg-white px-4 py-3">
                    <span className="text-[14px] font-bold tracking-tight text-[var(--ds-navy)]">
                      {state.preferences.storeName}
                    </span>
                    <span className="text-[11px] font-medium text-[var(--ds-slate)]">
                      {previewViewport === 'mobile'
                        ? 'Menu · Cart'
                        : 'Catalogue · Our Authors · Collections · Cart'}
                    </span>
                  </div>

                  {/* Simulated Flyers (Max 3) */}
                  <div className="space-y-5 p-4">
                    <div
                      className={
                        previewViewport === 'mobile'
                          ? 'grid grid-cols-1 gap-3'
                          : 'grid grid-cols-3 gap-3'
                      }
                    >
                      {activeFlyers.map((flyer) => (
                        <div
                          key={flyer.id}
                          className="rounded-[12px] p-4"
                          style={{
                            backgroundColor: flyerBg[flyer.palette],
                            color: flyer.palette === 'sand' ? '#1D1D1F' : '#FFFFFF',
                          }}
                        >
                          <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">
                            {flyer.kicker}
                          </p>
                          <h4 className="mt-1 text-[15px] font-bold leading-snug">{flyer.title}</h4>
                          <p className="mt-1 text-[12px] opacity-90">{flyer.subtitle}</p>
                          <span className="mt-3 inline-block rounded-[6px] bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
                            {flyer.ctaLabel} →
                          </span>
                        </div>
                      ))}
                    </div>

                    {/* Featured Shelf Preview */}
                    <div>
                      <h5 className="mb-2 text-[13px] font-bold text-[var(--ds-navy)]">
                        Featured Books ({featuredBooks.length})
                      </h5>
                      <div
                        className={
                          previewViewport === 'mobile'
                            ? 'grid grid-cols-1 gap-2.5'
                            : 'grid grid-cols-3 gap-3'
                        }
                      >
                        {featuredBooks.map((book) => (
                          <div
                            key={book.id}
                            className="flex items-center gap-3 rounded-[10px] border border-[var(--ds-border)] bg-white p-2.5"
                          >
                            <BookCoverArt
                              title={book.title}
                              palette={book.coverPalette}
                              size="sm"
                            />
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-bold text-[var(--ds-text)]">
                                {book.title}
                              </p>
                              <p className="text-[11px] text-[var(--ds-text-muted)]">
                                From{' '}
                                {formatInr(
                                  Math.min(...book.editions.map((e) => e.salePricePaise)),
                                )}
                              </p>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Bestsellers Preview */}
                    <div>
                      <h5 className="mb-2 text-[13px] font-bold text-[var(--ds-navy)]">
                        Bestsellers ({bestsellerBooks.length})
                      </h5>
                      <div className="flex flex-wrap gap-2 text-[11px] text-[var(--ds-slate)]">
                        {bestsellerBooks.map((b) => (
                          <span
                            key={b.id}
                            className="rounded border border-[var(--ds-border)] bg-white px-2.5 py-1 font-medium"
                          >
                            {b.title}
                          </span>
                        ))}
                      </div>
                    </div>
                  </div>
                </div>
              </DsSection>
            ),
          },
        ]}
      />

      {/* Flyer Modal */}
      <DsDialog
        open={flyerOpen}
        onOpenChange={setFlyerOpen}
        title={flyerId ? 'Edit Homepage Flyer' : 'Add Homepage Flyer'}
        description={`Homepage supports up to ${MAX_HOMEPAGE_FLYERS} curated flyers.`}
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setFlyerOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={submitFlyer}>
              Save Flyer
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          {flyerErr && (
            <p role="alert" className="text-[12px] font-medium text-[var(--ds-danger-text)]">
              {flyerErr}
            </p>
          )}
          <DsInput
            label="Kicker Label"
            value={flyerKicker}
            onChange={(e) => setFlyerKicker(e.target.value)}
          />
          <DsInput
            label="Headline"
            required
            value={flyerTitle}
            onChange={(e) => setFlyerTitle(e.target.value)}
          />
          <DsInput
            label="Subtitle"
            value={flyerSubtitle}
            onChange={(e) => setFlyerSubtitle(e.target.value)}
          />
          <div className="grid grid-cols-2 gap-3">
            <DsInput
              label="CTA Button Text"
              value={flyerCta}
              onChange={(e) => setFlyerCta(e.target.value)}
            />
            <DsInput
              label="Target Route"
              value={flyerTarget}
              onChange={(e) => setFlyerTarget(e.target.value)}
            />
          </div>
          <DsSelect
            label="Brand Surface Tone"
            value={flyerPalette}
            onValueChange={(v) => setFlyerPalette(v as CoverPalette)}
            options={[
              { value: 'navy', label: 'Astralink Navy' },
              { value: 'copper', label: 'Signature Copper' },
              { value: 'forest', label: 'Archival Forest' },
              { value: 'slate', label: 'Deep Slate' },
              { value: 'plum', label: 'Heritage Plum' },
              { value: 'sand', label: 'Warm Parchment' },
            ]}
          />
          <label className="inline-flex items-center gap-2 text-[13px] font-semibold">
            <input
              type="checkbox"
              checked={flyerActive}
              onChange={(e) => setFlyerActive(e.target.checked)}
            />
            Display flyer on homepage
          </label>
        </div>
      </DsDialog>

      {/* Banner Modal */}
      <DsDialog
        open={bannerOpen}
        onOpenChange={setBannerOpen}
        title="Add Announcement Banner"
        footer={
          <>
            <DsButton variant="secondary" onClick={() => setBannerOpen(false)}>
              Cancel
            </DsButton>
            <DsButton variant="primary" onClick={addBanner}>
              Add Banner
            </DsButton>
          </>
        }
      >
        <div className="space-y-3">
          <DsInput
            label="Banner Message"
            required
            value={bannerMsg}
            onChange={(e) => setBannerMsg(e.target.value)}
            placeholder="Free metro shipping on orders above ₹799"
          />
          <div className="grid grid-cols-2 gap-3">
            <DsInput
              label="CTA Text"
              value={bannerCta}
              onChange={(e) => setBannerCta(e.target.value)}
            />
            <DsInput
              label="Target Path"
              value={bannerPath}
              onChange={(e) => setBannerPath(e.target.value)}
            />
          </div>
          <DsSelect
            label="Tone"
            value={bannerTone}
            onValueChange={(v) => setBannerTone(v as typeof bannerTone)}
            options={[
              { value: 'navy', label: 'Astralink Navy' },
              { value: 'copper', label: 'Signature Copper' },
              { value: 'neutral', label: 'Neutral Slate' },
            ]}
          />
        </div>
      </DsDialog>
    </div>
  );
}
