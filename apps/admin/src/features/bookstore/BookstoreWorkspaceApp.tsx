import { useCallback, useEffect, useMemo, useState } from 'react';
import { Toaster, toast } from 'sonner';
import BookstoreShell from './BookstoreShell';
import {
  adjustInventoryStock,
  advanceOrderFulfillment,
  buildBookstoreHash,
  getBookLowStockEditions,
  parseBookstoreRoute,
  reconcileRevisionConflict,
  removeHomepageFlyer,
  simulateRevisionConflict,
  transitionBookPublication,
  updateDispatchSettings,
  updateStoreSettings,
  updateStorefrontMerchandising,
  upsertAuthor,
  upsertBook,
  upsertCategory,
  upsertCollection,
  upsertDiscount,
  upsertHomepageFlyer,
  upsertShippingZone,
} from './bookstoreStore';
import { createSyntheticBookstoreState } from './syntheticData';
import type {
  ActionResult,
  BookstoreRole,
  BookstoreSectionId,
  BookstoreState,
  PublishingProjectSummary,
} from './types';
import OverviewModule from './modules/OverviewModule';
import BooksEditionsModule from './modules/BooksEditionsModule';
import AuthorCatalogueModule from './modules/AuthorCatalogueModule';
import CategoriesCollectionsModule from './modules/CategoriesCollectionsModule';
import InventoryModule from './modules/InventoryModule';
import OrdersFulfillmentModule from './modules/OrdersFulfillmentModule';
import CustomersModule from './modules/CustomersModule';
import DiscountsModule from './modules/DiscountsModule';
import ShippingModule from './modules/ShippingModule';
import StorefrontModule from './modules/StorefrontModule';
import DraftPublicationModule from './modules/DraftPublicationModule';
import ReportsAuditModule from './modules/ReportsAuditModule';
import StoreSettingsModule from './modules/StoreSettingsModule';

import {
  canAccessSyntheticBookstore,
  resolveBookstoreWorkspaceAvailability,
  type AppRuntimeMode,
} from '../../domain/appMode';
import {
  createCommerceAdminClient,
  mapLiveCommerceToBookstoreState,
  type BearerTokenProvider,
  type LiveCommerceStatus,
  type LivePublishingPlan,
} from '../../integration/commerceAdminClient';

export interface BookstoreWorkspaceAppProps {
  runtimeMode: AppRuntimeMode;
  appearanceTheme: 'classic' | 'website';
  appearanceMotion: 'enhanced' | 'reduced';
  publishingProjects: PublishingProjectSummary[];
  getBearerToken?: BearerTokenProvider;
  onExitToPublishing: () => void;
  onOpenAuthorPortal: () => void;
}

export default function BookstoreWorkspaceApp({
  runtimeMode,
  appearanceTheme,
  appearanceMotion,
  publishingProjects,
  getBearerToken,
  onExitToPublishing,
  onOpenAuthorPortal,
}: BookstoreWorkspaceAppProps) {
  const previewAuthorized = canAccessSyntheticBookstore(runtimeMode);
  const availability = resolveBookstoreWorkspaceAvailability(runtimeMode);

  const [state, setState] = useState<BookstoreState | null>(() =>
    previewAuthorized ? createSyntheticBookstoreState() : null,
  );
  const [simulatedLoading, setSimulatedLoading] = useState(false);
  const [liveLoading, setLiveLoading] = useState(false);
  const [liveStatus, setLiveStatus] = useState<LiveCommerceStatus | null>(null);
  const [livePlans, setLivePlans] = useState<LivePublishingPlan[]>([]);
  const [liveError, setLiveError] = useState<string>('');
  const [routeState, setRouteState] = useState(() => parseBookstoreRoute(location.hash));

  const commerceClient = useMemo(
    () => (!previewAuthorized && getBearerToken ? createCommerceAdminClient(getBearerToken) : null),
    [previewAuthorized, getBearerToken],
  );

  const loadLiveCommerce = useCallback(async () => {
    if (!commerceClient) return;
    setLiveLoading(true);
    setLiveError('');
    try {
      const status = await commerceClient.getStatus();
      setLiveStatus(status);
      if (!status.configured || !status.reachable) {
        setState(null);
        setLivePlans([]);
        setLiveError(
          status.error ||
            (status.missingVars.length > 0
              ? `Medusa backend configuration incomplete (${status.missingVars.join(', ')}).`
              : 'Medusa backend is currently unreachable.'),
        );
        return;
      }

      const [booksRes, authorsRes, plansRes, catsRes, colsRes, promosRes, shippingRes, ordersRes] = await Promise.all([
        commerceClient.listBooks(),
        commerceClient.listAuthors().catch(() => ({ authors: [] })),
        commerceClient.listPlans(),
        commerceClient.listCategories(),
        commerceClient.listCollections(),
        commerceClient.listPromotions().catch(() => ({ promotions: [] })),
        commerceClient.getShipping().catch(() => ({ zones: [], dispatch: undefined })),
        commerceClient.listOrders().catch(() => ({ orders: [] })),
      ]);

      setLivePlans(plansRes.plans);
      setState(
        mapLiveCommerceToBookstoreState({
          status,
          products: booksRes.books,
          authors: authorsRes.authors,
          categories: catsRes.categories,
          collections: colsRes.collections,
          promotions: promosRes.promotions,
          shippingZones: shippingRes.zones,
          dispatchSettings: shippingRes.dispatch,
          orders: ordersRes.orders,
        }),
      );
    } catch (err) {
      setState(null);
      setLiveError(
        err instanceof Error ? err.message : 'Unable to connect to Medusa commerce backend.',
      );
    } finally {
      setLiveLoading(false);
    }
  }, [commerceClient]);

  useEffect(() => {
    if (previewAuthorized) {
      setLiveStatus(null);
      setLivePlans([]);
      setLiveError('');
      setState((prev) => (prev?.isSynthetic ? prev : createSyntheticBookstoreState()));
      return;
    }
    if (commerceClient) {
      void loadLiveCommerce();
    } else {
      setState(null);
    }
  }, [previewAuthorized, commerceClient, loadLiveCommerce]);

  useEffect(() => {
    const onHash = () => {
      setRouteState(parseBookstoreRoute(location.hash));
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const navigateSection = useCallback((section: BookstoreSectionId, recordId = '') => {
    location.hash = buildBookstoreHash(section, recordId);
    setRouteState({ section, recordId });
  }, []);

  const notifyResult = useCallback(<T,>(res: ActionResult<T>): ActionResult<T> => {
    if (res.ok) {
      toast.success(res.message);
    } else {
      toast.error(res.message);
    }
    return res;
  }, []);

  const counts = useMemo(
    () =>
      state
        ? {
            pendingApprovals: state.books.filter(
              (b) => b.publicationState === 'In Review' || b.publicationState === 'Approved',
            ).length,
            lowStock: getBookLowStockEditions(state.books).length,
            openOrders: state.orders.filter(
              (o) =>
                o.physicalStatus === 'Unfulfilled' ||
                o.physicalStatus === 'Packed' ||
                o.digitalStatus === 'Pending Issue',
            ).length,
          }
        : { pendingApprovals: 0, lowStock: 0, openOrders: 0 },
    [state],
  );

  const isLiveBackend = !previewAuthorized && Boolean(state && !state.isSynthetic && liveStatus?.reachable);

  if (!state) {
    return (
      <main
        className="auth-gate"
        data-theme={appearanceTheme}
        data-motion={appearanceMotion}
        aria-label="Bookstore workspace status"
      >
        <section className="panel auth-card" role="status">
          <div className="auth-brand">
            <img src={`${import.meta.env.BASE_URL}brand/astralink-horizontal.svg`} alt="Astralink Publishing" />
            <span>Bookstore</span>
          </div>
          <div className="detail-body">
            <h1>{liveLoading ? 'Connecting to Medusa Commerce…' : availability.title}</h1>
            <p className="muted">
              {liveLoading
                ? 'Checking server-side Medusa Admin connectivity, India/INR region, and sales channels.'
                : liveError || availability.message}
            </p>
            {liveStatus && liveStatus.missingVars.length > 0 && (
              <p className="muted">
                Missing server environment variables: <strong>{liveStatus.missingVars.join(', ')}</strong>
              </p>
            )}
            <div className="agreement-buttons">
              {commerceClient && !liveLoading && (
                <button
                  type="button"
                  className="secondary-button"
                  onClick={() => void loadLiveCommerce()}
                >
                  Retry Connection
                </button>
              )}
              <button type="button" className="primary-button" onClick={onExitToPublishing}>
                Return to Publishing
              </button>
            </div>
          </div>
        </section>
      </main>
    );
  }

  const handleRoleChange = (role: BookstoreRole) => {
    if (!previewAuthorized) return;
    setState((prev) => (prev ? { ...prev, role } : prev));
    toast.info(`Switched preview role to ${role.replace(/_/g, ' ')}.`);
  };

  const handleReset = () => {
    if (!previewAuthorized) return;
    setState(createSyntheticBookstoreState());
    toast.success('Reset synthetic Bookstore preview dataset.');
  };

  return (
    <>
      <Toaster position="bottom-right" richColors />
      <BookstoreShell
        section={routeState.section}
        recordId={routeState.recordId}
        role={state.role}
        appearanceTheme={appearanceTheme}
        appearanceMotion={appearanceMotion}
        counts={counts}
        simulatedLoading={simulatedLoading || liveLoading}
        isLiveBackend={isLiveBackend}
        onRefreshLive={() => void loadLiveCommerce()}
        onNavigateSection={navigateSection}
        onSwitchToPublishing={onExitToPublishing}
        onSwitchToPortal={onOpenAuthorPortal}
        onRoleChange={handleRoleChange}
        onResetDataset={handleReset}
        onToggleSimulatedLoading={() => setSimulatedLoading((v) => !v)}
      >
        {routeState.section === 'overview' && (
          <OverviewModule
            state={state}
            loading={simulatedLoading || liveLoading}
            onNavigate={navigateSection}
          />
        )}

        {routeState.section === 'books' && (
          <BooksEditionsModule
            state={state}
            publishingProjects={publishingProjects}
            initialRecordId={routeState.recordId}
            loading={simulatedLoading || liveLoading}
            onSaveBook={(input) => {
              const out = upsertBook(state, input);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                const existingBook = input.id ? state.books.find((b) => b.id === input.id) : undefined;
                const resolvedAuthorNames = input.authorIds
                  .map((aid) => state.authors.find((a) => a.id === aid)?.name)
                  .filter((name): name is string => Boolean(name));
                const coverUrl = input.coverImageUrl || existingBook?.coverImageUrl || '';
                const payload = {
                  title: input.title,
                  subtitle: input.subtitle,
                  handle: input.slug,
                  description: input.description,
                  ...(coverUrl ? { thumbnail: coverUrl } : {}),
                  categoryIds: input.categoryId ? [input.categoryId] : [],
                  collectionId: input.collectionIds[0] || null,
                  collectionIds: input.collectionIds,
                  authorIds: input.authorIds,
                  ...(resolvedAuthorNames.length > 0
                    ? { authorName: resolvedAuthorNames.join(', ') }
                    : {}),
                  language: input.language,
                  genre: input.genre,
                  imprint: input.imprint,
                  publishingProjectId: input.publishingProjectId,
                  featured: input.featured,
                  newArrival: input.newArrival,
                  bestseller: input.bestseller,
                  editions: input.editions.map((e) => ({
                    id: e.id,
                    format: e.format,
                    isbn13: e.isbn13,
                    sku: e.sku,
                    mrpInr: Math.round(e.mrpPaise / 100),
                    salePriceInr: Math.round(e.salePricePaise / 100),
                    stockOnHand: e.stockOnHand,
                    reorderPoint: e.reorderPoint,
                    weightGrams: e.weightGrams,
                    pages: e.pages,
                    active: e.active,
                  })),
                };
                void (existingBook && input.id
                  ? commerceClient.updateBook(input.id, payload)
                  : commerceClient.createBook(payload)
                )
                  .then(() => {
                    toast.success(`Saved "${input.title}" to Medusa Commerce.`);
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to save book to Medusa.');
                  });
                return { ok: true, message: `Syncing "${input.title}" with Medusa…`, data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
            onOpenPublication={(bookId) => navigateSection('publication', bookId)}
          />
        )}

        {routeState.section === 'authors' && (
          <AuthorCatalogueModule
            state={state}
            loading={simulatedLoading || liveLoading}
            onSaveAuthor={(input) => {
              const out = upsertAuthor(state, input);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                const existingAuthor = input.id
                  ? state.authors.find((a) => a.id === input.id)
                  : undefined;
                const payload = {
                  displayName: input.name,
                  slug: input.slug,
                  role: input.roleTitle,
                  location: input.city,
                  bio: input.biography,
                  awards: input.awards,
                  photoPalette: input.photoPalette,
                  initials: input.initials,
                  publicVisible: input.publicVisible,
                  featured: input.featured,
                  linkedBookIds: input.linkedBookIds,
                };
                void (existingAuthor && input.id
                  ? commerceClient.updateAuthor(input.id, payload)
                  : commerceClient.createAuthor(payload)
                )
                  .then(() => {
                    toast.success(`Saved author "${input.name}" to Astralink Catalogue.`);
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to save author profile.');
                  });
                return { ok: true, message: `Syncing author "${input.name}"…`, data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
          />
        )}

        {routeState.section === 'categories' && (
          <CategoriesCollectionsModule
            state={state}
            loading={simulatedLoading || liveLoading}
            onSaveCategory={(input) => {
              const out = upsertCategory(state, input);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                void commerceClient
                  .createCategory({
                    name: input.name,
                    handle: input.slug,
                    description: input.description,
                    parentCategoryId: input.parentId,
                    isActive: input.visible,
                  })
                  .then(() => {
                    toast.success(`Saved category "${input.name}" to Medusa.`);
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to save category.');
                  });
                return { ok: true, message: `Syncing category "${input.name}"…`, data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
            onSaveCollection={(input) => {
              const out = upsertCollection(state, input);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                void commerceClient
                  .createCollection({
                    title: input.title,
                    handle: input.slug,
                    description: input.description,
                    featured: input.featured,
                  })
                  .then(() => {
                    toast.success(`Saved collection "${input.title}" to Medusa.`);
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to save collection.');
                  });
                return { ok: true, message: `Syncing collection "${input.title}"…`, data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
          />
        )}

        {routeState.section === 'inventory' && (
          <InventoryModule
            state={state}
            initialRecordId={routeState.recordId}
            loading={simulatedLoading || liveLoading}
            onAdjustStock={(params) => {
              const out = adjustInventoryStock(state, params);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                const targetAlloc = state.inventory.find((i) => i.id === params.allocationId);
                const updatedAlloc = out.state.inventory.find((i) => i.id === params.allocationId);
                if (!targetAlloc?.medusaInventoryItemId || !updatedAlloc) {
                  return notifyResult({
                    ok: false,
                    code: 'NOT_FOUND',
                    message: 'Medusa inventory item link is missing for this edition.',
                  });
                }
                const nextStocked = updatedAlloc.available + updatedAlloc.reserved;
                void commerceClient
                  .adjustInventory(
                    targetAlloc.medusaInventoryItemId,
                    nextStocked,
                    targetAlloc.locationId,
                  )
                  .then(() => {
                    toast.success(`Updated Medusa inventory to ${nextStocked} units.`);
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to update Medusa stock.');
                  });
                return { ok: true, message: 'Syncing inventory level to Medusa…', data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
          />
        )}

        {routeState.section === 'orders' && (
          <OrdersFulfillmentModule
            state={state}
            initialRecordId={routeState.recordId}
            loading={simulatedLoading || liveLoading}
            onOrderAction={(params) => {
              const out = advanceOrderFulfillment(state, params);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                const payload: Record<string, unknown> =
                  params.action === 'dispatch'
                    ? {
                        action: 'ship',
                        courierName: params.courierName,
                        trackingNumber: params.trackingNumber,
                      }
                    : params.action === 'request_refund'
                      ? {
                          action: 'request_refund',
                          amountInr: Number((params.amountPaise / 100).toFixed(2)),
                          reason: params.reason,
                        }
                      : params.action === 'resolve_refund'
                        ? { action: 'resolve_refund', approve: params.approve }
                        : params.action === 'cancel'
                          ? { action: 'cancel', reason: params.reason }
                          : { action: params.action };
                void commerceClient
                  .orderFulfilmentAction(params.orderId, payload)
                  .then(() => {
                    toast.success(`Updated order ${params.orderId} in Medusa Commerce.`);
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to update order.');
                  });
                return { ok: true, message: 'Syncing order fulfilment update…', data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
          />
        )}

        {routeState.section === 'customers' && (
          <CustomersModule
            state={state}
            loading={simulatedLoading || liveLoading}
            onOpenOrder={(orderId) => navigateSection('orders', orderId)}
          />
        )}

        {routeState.section === 'discounts' && (
          <DiscountsModule
            state={state}
            loading={simulatedLoading || liveLoading}
            onSaveDiscount={(input) => {
              const out = upsertDiscount(state, input);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                const payload = {
                  code: input.code,
                  title: input.title,
                  type: input.type,
                  value: input.type === 'fixed' ? Math.round(input.value / 100) : input.value,
                  minOrderInr: Math.round(input.minOrderPaise / 100),
                  status: input.active ? 'active' : 'inactive',
                  startsAt: input.startsAt,
                  endsAt: input.endsAt,
                  productIds: input.eligibility === 'books' ? input.eligibleIds : [],
                  collectionIds: input.eligibility === 'collections' ? input.eligibleIds : [],
                };
                const existing = input.id && state.discounts.some((d) => d.id === input.id);
                void (existing && input.id
                  ? commerceClient.updatePromotion(input.id, payload)
                  : commerceClient.createPromotion(payload)
                )
                  .then(() => {
                    toast.success(`Saved promotion "${input.code}" to Medusa.`);
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to save promotion.');
                  });
                return { ok: true, message: `Syncing promotion "${input.code}"…`, data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
          />
        )}

        {routeState.section === 'shipping' && (
          <ShippingModule
            state={state}
            loading={simulatedLoading || liveLoading}
            onSaveZone={(zone) => {
              const out = upsertShippingZone(state, zone);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                void commerceClient
                  .saveShippingZone({
                    id: zone.id,
                    name: zone.name,
                    regions: zone.regions,
                    pincodePrefixes: zone.pincodePrefixes,
                    serviceable: zone.serviceable,
                    methods: zone.methods.map((m) => ({
                      id: m.id,
                      name: m.name,
                      carrier: m.carrier,
                      estimatedDays: m.estimatedDays,
                      flatRateInr: Math.round(m.flatRatePaise / 100),
                      freeThresholdInr: Math.round(m.freeThresholdPaise / 100),
                      codAvailable: m.codAvailable,
                      active: m.active,
                    })),
                  })
                  .then(() => {
                    toast.success(`Saved shipping zone "${zone.name}".`);
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to save shipping zone.');
                  });
                return { ok: true, message: `Syncing shipping zone "${zone.name}"…`, data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
            onSaveDispatchSettings={(next) => {
              const out = updateDispatchSettings(state, next);
              if (!out.result.ok) return notifyResult(out.result);
              if (isLiveBackend && commerceClient) {
                void commerceClient
                  .updateDispatchSettings({
                    originWarehouseName: next.originWarehouseName,
                    originPincode: next.originPincode,
                    handlingHours: next.handlingHours,
                    cutoffTimeIst: next.cutoffTimeIst,
                    autoAssignAwb: next.autoAssignAwb,
                    enableCod: next.enableCod,
                    maxCodOrderInr: Math.round(next.maxCodOrderPaise / 100),
                  })
                  .then(() => {
                    toast.success('Saved dispatch settings.');
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(err instanceof Error ? err.message : 'Failed to save dispatch settings.');
                  });
                return { ok: true, message: 'Syncing dispatch settings…', data: out.result.data };
              }
              setState(out.state);
              return notifyResult(out.result);
            }}
          />
        )}

        {routeState.section === 'storefront' && (
          <StorefrontModule
            state={state}
            loading={simulatedLoading || liveLoading}
            onSaveFlyer={(flyer) => {
              const out = upsertHomepageFlyer(state, flyer);
              if (out.result.ok) setState(out.state);
              return notifyResult(out.result);
            }}
            onRemoveFlyer={(flyerId) => {
              const out = removeHomepageFlyer(state, flyerId);
              if (out.result.ok) setState(out.state);
              return notifyResult(out.result);
            }}
            onUpdateMerchandising={(patch, summary) => {
              const out = updateStorefrontMerchandising(state, patch, summary);
              if (out.result.ok) setState(out.state);
              return notifyResult(out.result);
            }}
          />
        )}

        {routeState.section === 'publication' && (
          <DraftPublicationModule
            state={state}
            initialRecordId={routeState.recordId}
            loading={simulatedLoading || liveLoading}
            onTransition={(params) => {
              if (
                isLiveBackend &&
                commerceClient &&
                (params.targetState === 'Published' || params.targetState === 'Withdrawn')
              ) {
                const action = params.targetState === 'Published' ? 'publish' : 'withdraw';
                void commerceClient
                  .setBookPublication(params.bookId, action)
                  .then(() => {
                    toast.success(
                      action === 'publish'
                        ? 'Published book to live Medusa Bookstore channel.'
                        : 'Withdrew book from live Medusa Bookstore channel.',
                    );
                    return loadLiveCommerce();
                  })
                  .catch((err) => {
                    toast.error(
                      err instanceof Error ? err.message : 'Failed to update Medusa publication state.',
                    );
                  });
                return { ok: true, message: 'Updating Medusa publication status…' };
              }
              const out = transitionBookPublication(state, params);
              if (out.result.ok) setState(out.state);
              return notifyResult(out.result);
            }}
            onSimulateConflict={(bookId) => {
              if (isLiveBackend) return;
              setState((prev) => (prev ? simulateRevisionConflict(prev, bookId) : prev));
              toast.warning('Simulated concurrent server revision update (stale preview conflict).');
            }}
            onReconcileConflict={(bookId) => {
              if (isLiveBackend) {
                void loadLiveCommerce();
                return;
              }
              setState((prev) => (prev ? reconcileRevisionConflict(prev, bookId) : prev));
              toast.success('Reloaded latest authoritative revision and digest.');
            }}
          />
        )}

        {routeState.section === 'reports' && (
          <ReportsAuditModule
            state={state}
            loading={simulatedLoading || liveLoading}
            onToast={(msg) => toast.info(msg)}
          />
        )}

        {routeState.section === 'settings' && (
          <StoreSettingsModule
            state={state}
            liveStatus={liveStatus}
            livePlans={livePlans}
            onSavePlan={
              isLiveBackend && commerceClient
                ? async (productId, patch) => {
                    try {
                      await commerceClient.updatePlan(productId, patch);
                      toast.success('Updated publishing plan in Medusa Commerce.');
                      await loadLiveCommerce();
                      return { ok: true, message: 'Publishing plan updated in Medusa.' };
                    } catch (err) {
                      const message =
                        err instanceof Error ? err.message : 'Failed to update publishing plan.';
                      toast.error(message);
                      return { ok: false, message };
                    }
                  }
                : undefined
            }
            onSaveSettings={(prefs, catCfg) => {
              const out = updateStoreSettings(state, prefs, catCfg);
              if (out.result.ok) setState(out.state);
              return notifyResult(out.result);
            }}
          />
        )}
      </BookstoreShell>
    </>
  );
}
