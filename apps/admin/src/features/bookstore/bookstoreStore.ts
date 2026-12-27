import { BOOKSTORE_SECTIONS, MAX_HOMEPAGE_FLYERS } from './syntheticData.ts';
import type {
  ActionResult,
  AuditLogEntry,
  BookEdition,
  BookstorePermissions,
  BookstoreRole,
  BookstoreSectionId,
  BookstoreState,
  CatalogueAuthor,
  CatalogueConfiguration,
  DiscountCoupon,
  DispatchSettings,
  EditorialSection,
  HomepageFlyer,
  InventoryMovementType,
  PublicationState,
  ShippingZone,
  StoreBook,
  StoreCategory,
  StoreCollection,
  StoreOrder,
  StorePreferences,
  StorefrontBanner,
} from './types';

export function isBookstoreHash(hash: string): boolean {
  const first = hash.replace(/^#\/?/, '').split('/')[0];
  return first === 'bookstore';
}

export function parseBookstoreRoute(hash: string): {
  section: BookstoreSectionId;
  recordId: string;
} {
  const parts = hash.replace(/^#\/?/, '').split('/');
  const rawSection = parts[1] ?? 'overview';
  const valid = BOOKSTORE_SECTIONS.some((s) => s.id === rawSection);
  let recordId = '';
  try {
    recordId = decodeURIComponent(parts[2] ?? '');
  } catch {
    recordId = '';
  }
  return {
    section: valid ? (rawSection as BookstoreSectionId) : 'overview',
    recordId,
  };
}

export function buildBookstoreHash(section: BookstoreSectionId, recordId = ''): string {
  return (
    '#/bookstore/' +
    section +
    (recordId ? '/' + encodeURIComponent(recordId) : '')
  );
}

export function getPermissionsForRole(role: BookstoreRole): BookstorePermissions {
  if (role === 'catalogue_publisher') {
    return {
      canManageBooks: true,
      canManageAuthors: true,
      canManageCategories: true,
      canManageInventory: true,
      canManageOrders: true,
      canManageCustomers: true,
      canManageDiscounts: true,
      canManageShipping: true,
      canManageStorefront: true,
      canSubmitReview: true,
      canApprovePublication: true,
      canWithdrawPublication: true,
      canManageSettings: true,
      canExportReports: true,
    };
  }
  if (role === 'catalogue_manager') {
    return {
      canManageBooks: true,
      canManageAuthors: true,
      canManageCategories: true,
      canManageInventory: true,
      canManageOrders: true,
      canManageCustomers: true,
      canManageDiscounts: true,
      canManageShipping: true,
      canManageStorefront: true,
      canSubmitReview: true,
      canApprovePublication: false,
      canWithdrawPublication: false,
      canManageSettings: false,
      canExportReports: true,
    };
  }
  return {
    canManageBooks: false,
    canManageAuthors: false,
    canManageCategories: false,
    canManageInventory: false,
    canManageOrders: false,
    canManageCustomers: false,
    canManageDiscounts: false,
    canManageShipping: false,
    canManageStorefront: false,
    canSubmitReview: false,
    canApprovePublication: false,
    canWithdrawPublication: false,
    canManageSettings: false,
    canExportReports: true,
  };
}

export function formatInr(paise: number): string {
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  }).format(rupees);
}

export function formatDateTimeShort(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(d);
}

export function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Deterministic 64-hex digest generator for synthetic revision verification. */
export function computeDeterministicDigest(seed: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < seed.length; i++) {
    const ch = seed.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (ch + i), 0x85ebca6b) >>> 0;
  }
  let out = '';
  for (let round = 0; round < 8; round++) {
    h1 = Math.imul(h1 ^ (h2 >>> 3) ^ (round * 31), 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (h1 << 5) ^ (round * 17), 0x85ebca6b) >>> 0;
    out += (h1 ^ h2).toString(16).padStart(8, '0');
  }
  return out.slice(0, 64);
}

function nowIso(): string {
  return new Date().toISOString();
}

function makeId(prefix: string): string {
  return `${prefix}-${Date.now().toString(36).toUpperCase()}-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
}

function appendAudit(
  state: BookstoreState,
  entry: Omit<AuditLogEntry, 'id' | 'timestamp' | 'actor' | 'role'>,
): AuditLogEntry[] {
  const created: AuditLogEntry = {
    id: makeId('SYN-AUD'),
    timestamp: nowIso(),
    actor: state.actorName,
    role: state.role,
    ...entry,
  };
  return [created, ...state.auditLogs].slice(0, 250);
}

export function isValidIsbn13(isbn: string): boolean {
  const digits = isbn.replace(/[-\s]/g, '');
  return /^\d{13}$/.test(digits);
}

export interface ReadinessCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
}

export function evaluatePublicationReadiness(
  book: StoreBook,
  state: BookstoreState,
): ReadinessCheckItem[] {
  const linkedAuthors = state.authors.filter((a) => book.authorIds.includes(a.id));
  const hasPublicAuthor = linkedAuthors.some((a) => a.publicVisible);
  const activeEditions = book.editions.filter((e) => e.active);
  const validIsbns = activeEditions.length > 0 && activeEditions.every((e) => isValidIsbn13(e.isbn13));
  const validPricing =
    activeEditions.length > 0 &&
    activeEditions.every((e) => e.salePricePaise > 0 && e.salePricePaise <= e.mrpPaise);
  const categoryExists = state.categories.some((c) => c.id === book.categoryId);

  return [
    {
      id: 'editorial',
      label: 'Title, subtitle & public description complete',
      passed: book.title.trim().length >= 3 && book.description.trim().length >= 25,
      detail:
        book.description.trim().length >= 25
          ? 'Editorial metadata meets storefront quality threshold.'
          : 'Add a public description of at least 25 characters.',
    },
    {
      id: 'author',
      label: 'At least one publicly visible author linked',
      passed: linkedAuthors.length > 0 && hasPublicAuthor,
      detail: hasPublicAuthor
        ? `Linked to ${linkedAuthors.map((a) => a.name).join(', ')}.`
        : 'Link an author with Public Profile Visibility enabled.',
    },
    {
      id: 'editions',
      label: 'Active editions with valid 13-digit ISBNs & SKUs',
      passed: validIsbns && activeEditions.every((e) => e.sku.trim().length >= 4),
      detail: validIsbns
        ? `${activeEditions.length} active edition(s) validated.`
        : 'Ensure every active edition has a 13-digit ISBN and SKU.',
    },
    {
      id: 'pricing',
      label: 'INR pricing validated (sale price ≤ MRP)',
      passed: validPricing,
      detail: validPricing
        ? 'All edition prices follow integer INR paise rules.'
        : 'Check that sale price is positive and does not exceed MRP.',
    },
    {
      id: 'category',
      label: 'Assigned to an active storefront category',
      passed: categoryExists,
      detail: categoryExists
        ? `Category assigned (${state.categories.find((c) => c.id === book.categoryId)?.name}).`
        : 'Assign a primary category before publication.',
    },
  ];
}

export const ALLOWED_PUBLICATION_TRANSITIONS: Record<PublicationState, PublicationState[]> = {
  Draft: ['In Review', 'Archived'],
  'In Review': ['Approved', 'Draft'],
  Approved: ['Published', 'In Review', 'Archived'],
  Published: ['Withdrawn'],
  Withdrawn: ['In Review', 'Archived'],
  Archived: ['Draft'],
};

/* ---------------- Books & Editions Mutations ---------------- */

export function upsertBook(
  state: BookstoreState,
  input: Omit<StoreBook, 'id' | 'revision' | 'digest' | 'updatedAt' | 'unitsSold30d' | 'revenue30dPaise'> & {
    id?: string;
  },
): { state: BookstoreState; result: ActionResult<StoreBook> } {
  const perms = getPermissionsForRole(state.role);
  if (!perms.canManageBooks) {
    return {
      state,
      result: {
        ok: false,
        code: 'PERMISSION_DENIED',
        message: 'Your current role does not have permission to create or edit books.',
      },
    };
  }
  if (!input.title.trim()) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Book title is required.' },
    };
  }
  if (input.editions.length === 0) {
    return {
      state,
      result: {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Add at least one edition (Paperback, Hardcover, or eBook).',
      },
    };
  }
  for (const ed of input.editions) {
    if (!isValidIsbn13(ed.isbn13)) {
      return {
        state,
        result: {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Edition ${ed.format} requires a valid 13-digit ISBN.`,
        },
      };
    }
    if (!ed.sku.trim()) {
      return {
        state,
        result: {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Edition ${ed.format} requires a SKU.`,
        },
      };
    }
    if (ed.salePricePaise <= 0 || ed.mrpPaise <= 0 || ed.salePricePaise > ed.mrpPaise) {
      return {
        state,
        result: {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Edition ${ed.format} sale price must be > 0 and ≤ MRP.`,
        },
      };
    }
  }

  const existing = input.id ? state.books.find((b) => b.id === input.id) : undefined;
  const slug = slugify(input.slug || input.title);
  const duplicateSlug = state.books.some((b) => b.slug === slug && b.id !== existing?.id);
  if (duplicateSlug) {
    return {
      state,
      result: {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: `Slug "${slug}" is already used by another book.`,
      },
    };
  }

  const id = existing?.id ?? makeId('SYN-BK');
  const nextRevision = (existing?.revision ?? 0) + 1;
  const updatedAt = nowIso();
  const digest = computeDeterministicDigest(
    `${id}:${nextRevision}:${input.title}:${input.editions.map((e) => `${e.sku}:${e.salePricePaise}`).join('|')}`,
  );

  const saved: StoreBook = {
    ...input,
    id,
    slug,
    revision: nextRevision,
    digest,
    updatedAt,
    unitsSold30d: existing?.unitsSold30d ?? 0,
    revenue30dPaise: existing?.revenue30dPaise ?? 0,
    publishedAt: existing?.publishedAt,
  };

  const books = existing
    ? state.books.map((b) => (b.id === id ? saved : b))
    : [saved, ...state.books];

  // Keep author linkedBookIds synchronized
  const authors = state.authors.map((a) => {
    const shouldLink = saved.authorIds.includes(a.id);
    const hasLink = a.linkedBookIds.includes(id);
    if (shouldLink && !hasLink) {
      return { ...a, linkedBookIds: [...a.linkedBookIds, id] };
    }
    if (!shouldLink && hasLink) {
      return { ...a, linkedBookIds: a.linkedBookIds.filter((bid) => bid !== id) };
    }
    return a;
  });

  // Ensure physical editions have a primary warehouse inventory allocation if newly created
  const primaryLoc = state.locations.find((l) => l.primary) ?? state.locations[0];
  let inventory = state.inventory;
  if (primaryLoc) {
    const additions = saved.editions
      .filter((ed) => ed.format !== 'eBook')
      .filter((ed) => !inventory.some((inv) => inv.bookId === id && inv.editionId === ed.id))
      .map((ed) => ({
        id: makeId('SYN-INV'),
        bookId: id,
        editionId: ed.id,
        locationId: primaryLoc.id,
        available: ed.stockOnHand,
        reserved: ed.reservedQty,
        reorderThreshold: ed.reorderPoint || state.preferences.lowStockDefaultThreshold,
        binCode: 'NEW-01',
        updatedAt,
      }));
    if (additions.length > 0) {
      inventory = [...additions, ...inventory];
    }
  }

  return {
    state: {
      ...state,
      books,
      authors,
      inventory,
      auditLogs: appendAudit(state, {
        module: 'books',
        action: existing ? 'UPDATE_BOOK' : 'CREATE_BOOK',
        entityType: 'StoreBook',
        entityId: id,
        summary: `${existing ? 'Updated' : 'Created'} "${saved.title}" (rev ${nextRevision}, ${saved.editions.length} edition(s)).`,
        severity: 'info',
      }),
    },
    result: {
      ok: true,
      message: existing ? `Saved changes to "${saved.title}".` : `Added "${saved.title}" to catalogue.`,
      data: saved,
    },
  };
}

/* ---------------- Author Catalogue Mutations ---------------- */

export function upsertAuthor(
  state: BookstoreState,
  input: Omit<CatalogueAuthor, 'id' | 'updatedAt'> & { id?: string },
): { state: BookstoreState; result: ActionResult<CatalogueAuthor> } {
  const perms = getPermissionsForRole(state.role);
  if (!perms.canManageAuthors) {
    return {
      state,
      result: {
        ok: false,
        code: 'PERMISSION_DENIED',
        message: 'Your role cannot edit the Author Catalogue.',
      },
    };
  }
  if (!input.name.trim()) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Author name is required.' },
    };
  }
  const slug = slugify(input.slug || input.name);
  const existing = input.id ? state.authors.find((a) => a.id === input.id) : undefined;
  if (state.authors.some((a) => a.slug === slug && a.id !== existing?.id)) {
    return {
      state,
      result: {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: `Canonical slug "${slug}" is already assigned to another author.`,
      },
    };
  }

  const id = existing?.id ?? makeId('SYN-AU');
  const saved: CatalogueAuthor = {
    ...input,
    id,
    slug,
    initials:
      input.initials.trim().toUpperCase().slice(0, 2) ||
      input.name
        .trim()
        .split(/\s+/)
        .map((w) => w[0])
        .join('')
        .toUpperCase()
        .slice(0, 2),
    updatedAt: nowIso(),
  };

  const authors = existing
    ? state.authors.map((a) => (a.id === id ? saved : a))
    : [saved, ...state.authors];

  return {
    state: {
      ...state,
      authors,
      auditLogs: appendAudit(state, {
        module: 'authors',
        action: existing ? 'UPDATE_AUTHOR' : 'CREATE_AUTHOR',
        entityType: 'CatalogueAuthor',
        entityId: id,
        summary: `${existing ? 'Updated' : 'Created'} author profile "${saved.name}" (/${saved.slug}, ${saved.publicVisible ? 'Public' : 'Hidden'}).`,
        severity: 'info',
      }),
    },
    result: {
      ok: true,
      message: existing ? `Updated author "${saved.name}".` : `Added author "${saved.name}".`,
      data: saved,
    },
  };
}

/* ---------------- Categories & Collections Mutations ---------------- */

export function upsertCategory(
  state: BookstoreState,
  input: Omit<StoreCategory, 'id'> & { id?: string },
): { state: BookstoreState; result: ActionResult<StoreCategory> } {
  if (!getPermissionsForRole(state.role).canManageCategories) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Permission denied for category changes.' },
    };
  }
  if (!input.name.trim()) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Category name is required.' },
    };
  }
  const existing = input.id ? state.categories.find((c) => c.id === input.id) : undefined;
  const id = existing?.id ?? makeId('SYN-CAT');
  if (input.parentId && input.parentId === id) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'A category cannot be its own parent.' },
    };
  }
  const saved: StoreCategory = {
    ...input,
    id,
    slug: slugify(input.slug || input.name),
  };
  const categories = existing
    ? state.categories.map((c) => (c.id === id ? saved : c))
    : [...state.categories, saved];

  return {
    state: {
      ...state,
      categories,
      auditLogs: appendAudit(state, {
        module: 'categories',
        action: existing ? 'UPDATE_CATEGORY' : 'CREATE_CATEGORY',
        entityType: 'StoreCategory',
        entityId: id,
        summary: `${existing ? 'Updated' : 'Created'} category "${saved.name}".`,
        severity: 'info',
      }),
    },
    result: { ok: true, message: `Saved category "${saved.name}".`, data: saved },
  };
}

export function upsertCollection(
  state: BookstoreState,
  input: Omit<StoreCollection, 'id'> & { id?: string },
): { state: BookstoreState; result: ActionResult<StoreCollection> } {
  if (!getPermissionsForRole(state.role).canManageCategories) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Permission denied for collection changes.' },
    };
  }
  if (!input.title.trim()) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Collection title is required.' },
    };
  }
  const existing = input.id ? state.collections.find((c) => c.id === input.id) : undefined;
  const id = existing?.id ?? makeId('SYN-COL');
  const saved: StoreCollection = {
    ...input,
    id,
    slug: slugify(input.slug || input.title),
  };
  const collections = existing
    ? state.collections.map((c) => (c.id === id ? saved : c))
    : [...state.collections, saved];

  return {
    state: {
      ...state,
      collections,
      auditLogs: appendAudit(state, {
        module: 'categories',
        action: existing ? 'UPDATE_COLLECTION' : 'CREATE_COLLECTION',
        entityType: 'StoreCollection',
        entityId: id,
        summary: `${existing ? 'Updated' : 'Created'} collection "${saved.title}" (${saved.bookIds.length} book(s)).`,
        severity: 'info',
      }),
    },
    result: { ok: true, message: `Saved collection "${saved.title}".`, data: saved },
  };
}

/* ---------------- Inventory Mutations ---------------- */

export function adjustInventoryStock(
  state: BookstoreState,
  params: {
    allocationId: string;
    type: InventoryMovementType;
    delta: number;
    reference: string;
    note: string;
  },
): { state: BookstoreState; result: ActionResult } {
  if (!getPermissionsForRole(state.role).canManageInventory) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Your role cannot adjust warehouse stock.' },
    };
  }
  const alloc = state.inventory.find((i) => i.id === params.allocationId);
  if (!alloc) {
    return { state, result: { ok: false, code: 'NOT_FOUND', message: 'Inventory allocation not found.' } };
  }
  if (!Number.isInteger(params.delta) || params.delta === 0) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Adjustment quantity must be a non-zero integer.' },
    };
  }

  let nextAvailable = alloc.available;
  let nextReserved = alloc.reserved;
  if (params.type === 'Reservation') {
    const qty = Math.abs(params.delta);
    if (qty > alloc.available) {
      return {
        state,
        result: { ok: false, code: 'VALIDATION_ERROR', message: 'Cannot reserve more than available units.' },
      };
    }
    nextAvailable -= qty;
    nextReserved += qty;
  } else if (params.type === 'Release Reserve') {
    const qty = Math.abs(params.delta);
    if (qty > alloc.reserved) {
      return {
        state,
        result: { ok: false, code: 'VALIDATION_ERROR', message: 'Cannot release more than reserved units.' },
      };
    }
    nextAvailable += qty;
    nextReserved -= qty;
  } else {
    nextAvailable = alloc.available + params.delta;
    if (nextAvailable < 0) {
      return {
        state,
        result: {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: 'Stock adjustment cannot reduce available quantity below 0.',
        },
      };
    }
  }

  const ts = nowIso();
  const updatedInventory = state.inventory.map((item) =>
    item.id === alloc.id
      ? { ...item, available: nextAvailable, reserved: nextReserved, updatedAt: ts }
      : item,
  );

  // Sync aggregate stock back onto the matching book edition
  const totalAvailForEdition = updatedInventory
    .filter((i) => i.bookId === alloc.bookId && i.editionId === alloc.editionId)
    .reduce((sum, i) => sum + i.available, 0);
  const totalResForEdition = updatedInventory
    .filter((i) => i.bookId === alloc.bookId && i.editionId === alloc.editionId)
    .reduce((sum, i) => sum + i.reserved, 0);

  const books = state.books.map((b) =>
    b.id === alloc.bookId
      ? {
          ...b,
          editions: b.editions.map((ed) =>
            ed.id === alloc.editionId
              ? { ...ed, stockOnHand: totalAvailForEdition, reservedQty: totalResForEdition }
              : ed,
          ),
        }
      : b,
  );

  const movement = {
    id: makeId('SYN-MOV'),
    bookId: alloc.bookId,
    editionId: alloc.editionId,
    locationId: alloc.locationId,
    type: params.type,
    delta: params.delta,
    resultingAvailable: nextAvailable,
    reference: params.reference.trim() || 'MANUAL-ADJ',
    note: params.note.trim() || 'Manual inventory adjustment',
    actor: state.actorName,
    createdAt: ts,
  };

  return {
    state: {
      ...state,
      books,
      inventory: updatedInventory,
      movements: [movement, ...state.movements],
      auditLogs: appendAudit(state, {
        module: 'inventory',
        action: 'INVENTORY_ADJUSTMENT',
        entityType: 'InventoryAllocation',
        entityId: alloc.id,
        summary: `${params.type} (${params.delta > 0 ? '+' : ''}${params.delta}) on ${alloc.editionId}; new available: ${nextAvailable}.`,
        severity: nextAvailable <= alloc.reorderThreshold ? 'warning' : 'info',
      }),
    },
    result: {
      ok: true,
      message: `Inventory updated (${params.type}: ${params.delta > 0 ? '+' : ''}${params.delta}).`,
    },
  };
}

/* ---------------- Orders & Fulfillment Mutations ---------------- */

export function advanceOrderFulfillment(
  state: BookstoreState,
  params:
    | { orderId: string; action: 'pack' }
    | { orderId: string; action: 'dispatch'; courierName: string; trackingNumber: string }
    | { orderId: string; action: 'deliver' }
    | { orderId: string; action: 'issue_digital' }
    | { orderId: string; action: 'cancel'; reason: string }
    | { orderId: string; action: 'request_refund'; amountPaise: number; reason: string }
    | { orderId: string; action: 'resolve_refund'; approve: boolean },
): { state: BookstoreState; result: ActionResult<StoreOrder> } {
  if (!getPermissionsForRole(state.role).canManageOrders) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Your role cannot modify orders or fulfillment.' },
    };
  }
  const order = state.orders.find((o) => o.id === params.orderId);
  if (!order) {
    return { state, result: { ok: false, code: 'NOT_FOUND', message: 'Order not found.' } };
  }

  const ts = nowIso();
  let updated: StoreOrder = { ...order };
  let summary = '';

  switch (params.action) {
    case 'pack':
      if (order.physicalStatus !== 'Unfulfilled') {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Only unfulfilled physical orders can be packed.' } };
      }
      updated.physicalStatus = 'Packed';
      summary = `Marked ${order.orderNumber} as Packed for dispatch.`;
      break;
    case 'dispatch':
      if (!params.courierName.trim() || !params.trackingNumber.trim()) {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Courier name and tracking number are required.' } };
      }
      if (order.physicalStatus !== 'Packed' && order.physicalStatus !== 'Unfulfilled') {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Order is not eligible for dispatch.' } };
      }
      updated.physicalStatus = 'Dispatched';
      updated.courierName = params.courierName.trim();
      updated.trackingNumber = params.trackingNumber.trim();
      updated.dispatchedAt = ts;
      summary = `Dispatched ${order.orderNumber} via ${updated.courierName} (${updated.trackingNumber}).`;
      break;
    case 'deliver':
      if (order.physicalStatus !== 'Dispatched') {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Only dispatched shipments can be marked delivered.' } };
      }
      updated.physicalStatus = 'Delivered';
      updated.deliveredAt = ts;
      summary = `Confirmed delivery for ${order.orderNumber}.`;
      break;
    case 'issue_digital':
      if (order.digitalStatus === 'Not Applicable') {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Order has no digital eBook line items.' } };
      }
      updated.digitalStatus = 'Access Issued';
      updated.digitalLicenseKey = `AST-EBK-${Math.floor(1000 + Math.random() * 9000)}-${order.orderNumber.slice(-4)}`;
      updated.digitalIssuedAt = ts;
      summary = `Issued digital eBook access (${updated.digitalLicenseKey}) for ${order.orderNumber}.`;
      break;
    case 'cancel':
      if (!params.reason.trim()) {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Cancellation reason is required.' } };
      }
      if (order.physicalStatus === 'Delivered' || order.physicalStatus === 'Cancelled') {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Order cannot be cancelled in its current state.' } };
      }
      if (order.physicalStatus !== 'Not Applicable') updated.physicalStatus = 'Cancelled';
      if (order.digitalStatus !== 'Not Applicable') updated.digitalStatus = 'Revoked';
      updated.paymentStatus = order.paymentStatus === 'Paid' ? 'Refunded' : order.paymentStatus;
      updated.cancelledAt = ts;
      updated.cancelReason = params.reason.trim();
      summary = `Cancelled ${order.orderNumber}: ${updated.cancelReason}`;
      break;
    case 'request_refund':
      if (params.amountPaise <= 0 || params.amountPaise > order.totalPaise || !params.reason.trim()) {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Enter a valid refund amount (≤ order total) and reason.' } };
      }
      updated.refundRequest = {
        id: makeId('SYN-REF'),
        amountPaise: params.amountPaise,
        reason: params.reason.trim(),
        status: 'Requested',
        requestedAt: ts,
      };
      summary = `Logged refund request (${formatInr(params.amountPaise)}) on ${order.orderNumber}.`;
      break;
    case 'resolve_refund':
      if (!order.refundRequest || order.refundRequest.status !== 'Requested') {
        return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'No pending refund request on this order.' } };
      }
      updated.refundRequest = {
        ...order.refundRequest,
        status: params.approve ? 'Approved' : 'Rejected',
        resolvedAt: ts,
      };
      if (params.approve) {
        updated.paymentStatus =
          order.refundRequest.amountPaise >= order.totalPaise ? 'Refunded' : 'Partially Refunded';
      }
      summary = `${params.approve ? 'Approved' : 'Rejected'} refund on ${order.orderNumber}.`;
      break;
  }

  return {
    state: {
      ...state,
      orders: state.orders.map((o) => (o.id === order.id ? updated : o)),
      auditLogs: appendAudit(state, {
        module: 'orders',
        action: `ORDER_${params.action.toUpperCase()}`,
        entityType: 'StoreOrder',
        entityId: order.id,
        summary,
        severity: params.action === 'cancel' ? 'warning' : 'info',
      }),
    },
    result: { ok: true, message: summary, data: updated },
  };
}

/* ---------------- Discounts Mutations ---------------- */

export function upsertDiscount(
  state: BookstoreState,
  input: Omit<DiscountCoupon, 'id' | 'usedCount'> & { id?: string },
): { state: BookstoreState; result: ActionResult<DiscountCoupon> } {
  if (!getPermissionsForRole(state.role).canManageDiscounts) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Your role cannot manage discounts.' },
    };
  }
  const code = input.code.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '');
  if (code.length < 3) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Coupon code must be at least 3 alphanumeric characters.' },
    };
  }
  if (input.type === 'percentage' && (input.value <= 0 || input.value > 90)) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Percentage discount must be between 1% and 90%.' },
    };
  }
  if (input.type === 'fixed' && input.value <= 0) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Fixed discount value must be greater than ₹0.' },
    };
  }
  if (input.endsAt < input.startsAt) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'End date must be on or after start date.' },
    };
  }

  const existing = input.id ? state.discounts.find((d) => d.id === input.id) : undefined;
  if (state.discounts.some((d) => d.code === code && d.id !== existing?.id)) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: `Coupon code "${code}" already exists.` },
    };
  }

  const id = existing?.id ?? makeId('SYN-DSC');
  const saved: DiscountCoupon = {
    ...input,
    id,
    code,
    usedCount: existing?.usedCount ?? 0,
  };
  const discounts = existing
    ? state.discounts.map((d) => (d.id === id ? saved : d))
    : [saved, ...state.discounts];

  return {
    state: {
      ...state,
      discounts,
      auditLogs: appendAudit(state, {
        module: 'discounts',
        action: existing ? 'UPDATE_DISCOUNT' : 'CREATE_DISCOUNT',
        entityType: 'DiscountCoupon',
        entityId: id,
        summary: `${existing ? 'Updated' : 'Created'} coupon ${saved.code} (${saved.type === 'percentage' ? `${saved.value}%` : formatInr(saved.value)}).`,
        severity: 'info',
      }),
    },
    result: { ok: true, message: `Saved coupon ${saved.code}.`, data: saved },
  };
}

/* ---------------- Shipping Mutations ---------------- */

export function upsertShippingZone(
  state: BookstoreState,
  zone: Omit<ShippingZone, 'id'> & { id?: string },
): { state: BookstoreState; result: ActionResult<ShippingZone> } {
  if (!getPermissionsForRole(state.role).canManageShipping) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Your role cannot edit shipping zones.' },
    };
  }
  if (!zone.name.trim()) {
    return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Zone name is required.' } };
  }
  const existing = zone.id ? state.shippingZones.find((z) => z.id === zone.id) : undefined;
  const id = existing?.id ?? makeId('SYN-ZN');
  const saved: ShippingZone = { ...zone, id };
  const shippingZones = existing
    ? state.shippingZones.map((z) => (z.id === id ? saved : z))
    : [...state.shippingZones, saved];

  return {
    state: {
      ...state,
      shippingZones,
      auditLogs: appendAudit(state, {
        module: 'shipping',
        action: existing ? 'UPDATE_SHIPPING_ZONE' : 'CREATE_SHIPPING_ZONE',
        entityType: 'ShippingZone',
        entityId: id,
        summary: `${existing ? 'Updated' : 'Created'} shipping zone "${saved.name}".`,
        severity: 'info',
      }),
    },
    result: { ok: true, message: `Saved shipping zone "${saved.name}".`, data: saved },
  };
}

export function updateDispatchSettings(
  state: BookstoreState,
  next: DispatchSettings,
): { state: BookstoreState; result: ActionResult } {
  if (!getPermissionsForRole(state.role).canManageShipping) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Your role cannot edit dispatch settings.' },
    };
  }
  if (!/^\d{6}$/.test(next.originPincode.trim())) {
    return {
      state,
      result: { ok: false, code: 'VALIDATION_ERROR', message: 'Origin pincode must be a 6-digit Indian postal code.' },
    };
  }
  return {
    state: {
      ...state,
      dispatchSettings: next,
      auditLogs: appendAudit(state, {
        module: 'shipping',
        action: 'UPDATE_DISPATCH_SETTINGS',
        entityType: 'DispatchSettings',
        entityId: 'dispatch',
        summary: `Updated dispatch settings (origin ${next.originPincode}, handling ${next.handlingHours}h, COD ${next.enableCod ? 'on' : 'off'}).`,
        severity: 'info',
      }),
    },
    result: { ok: true, message: 'Dispatch settings updated.' },
  };
}

/* ---------------- Storefront Mutations (STRICT MAX 3 FLYERS) ---------------- */

export function upsertHomepageFlyer(
  state: BookstoreState,
  input: Omit<HomepageFlyer, 'id'> & { id?: string },
): { state: BookstoreState; result: ActionResult<HomepageFlyer> } {
  if (!getPermissionsForRole(state.role).canManageStorefront) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Your role cannot edit storefront flyers.' },
    };
  }
  const existing = input.id ? state.storefront.flyers.find((f) => f.id === input.id) : undefined;
  if (!existing && state.storefront.flyers.length >= MAX_HOMEPAGE_FLYERS) {
    return {
      state,
      result: {
        ok: false,
        code: 'LIMIT_EXCEEDED',
        message: `Storefront supports a maximum of ${MAX_HOMEPAGE_FLYERS} homepage flyers. Edit or remove an existing flyer first.`,
      },
    };
  }
  if (!input.title.trim()) {
    return { state, result: { ok: false, code: 'VALIDATION_ERROR', message: 'Flyer headline is required.' } };
  }

  const id = existing?.id ?? makeId('SYN-FLY');
  const saved: HomepageFlyer = { ...input, id };
  const flyers = existing
    ? state.storefront.flyers.map((f) => (f.id === id ? saved : f))
    : [...state.storefront.flyers, saved];

  return {
    state: {
      ...state,
      storefront: { ...state.storefront, flyers },
      auditLogs: appendAudit(state, {
        module: 'storefront',
        action: existing ? 'UPDATE_FLYER' : 'ADD_FLYER',
        entityType: 'HomepageFlyer',
        entityId: id,
        summary: `${existing ? 'Updated' : 'Added'} homepage flyer "${saved.title}" (${flyers.length}/${MAX_HOMEPAGE_FLYERS}).`,
        severity: 'info',
      }),
    },
    result: { ok: true, message: `Saved homepage flyer "${saved.title}".`, data: saved },
  };
}

export function removeHomepageFlyer(
  state: BookstoreState,
  flyerId: string,
): { state: BookstoreState; result: ActionResult } {
  if (!getPermissionsForRole(state.role).canManageStorefront) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Your role cannot remove storefront flyers.' },
    };
  }
  const target = state.storefront.flyers.find((f) => f.id === flyerId);
  if (!target) {
    return { state, result: { ok: false, code: 'NOT_FOUND', message: 'Flyer not found.' } };
  }
  const flyers = state.storefront.flyers
    .filter((f) => f.id !== flyerId)
    .map((f, idx) => ({ ...f, order: idx + 1 }));
  return {
    state: {
      ...state,
      storefront: { ...state.storefront, flyers },
      auditLogs: appendAudit(state, {
        module: 'storefront',
        action: 'REMOVE_FLYER',
        entityType: 'HomepageFlyer',
        entityId: flyerId,
        summary: `Removed homepage flyer "${target.title}".`,
        severity: 'info',
      }),
    },
    result: { ok: true, message: `Removed flyer "${target.title}".` },
  };
}

export function updateStorefrontMerchandising(
  state: BookstoreState,
  patch: Partial<{
    featuredBookIds: string[];
    newArrivalBookIds: string[];
    bestsellerBookIds: string[];
    curatedCollectionIds: string[];
    editorialSections: EditorialSection[];
    banners: StorefrontBanner[];
  }>,
  summary: string,
): { state: BookstoreState; result: ActionResult } {
  if (!getPermissionsForRole(state.role).canManageStorefront) {
    return {
      state,
      result: { ok: false, code: 'PERMISSION_DENIED', message: 'Your role cannot modify storefront layout.' },
    };
  }
  return {
    state: {
      ...state,
      storefront: { ...state.storefront, ...patch },
      auditLogs: appendAudit(state, {
        module: 'storefront',
        action: 'UPDATE_STOREFRONT',
        entityType: 'StorefrontConfig',
        entityId: 'storefront',
        summary,
        severity: 'info',
      }),
    },
    result: { ok: true, message: summary },
  };
}

/* ---------------- Draft & Publication Workflow ---------------- */

export function transitionBookPublication(
  state: BookstoreState,
  params: {
    bookId: string;
    targetState: PublicationState;
    expectedRevision: number;
    expectedDigest: string;
    note: string;
  },
): { state: BookstoreState; result: ActionResult<StoreBook> } {
  const perms = getPermissionsForRole(state.role);
  const book = state.books.find((b) => b.id === params.bookId);
  if (!book) {
    return { state, result: { ok: false, code: 'NOT_FOUND', message: 'Book record not found.' } };
  }

  // Permission enforcement by transition target
  const requiresApprover =
    params.targetState === 'Approved' ||
    params.targetState === 'Published' ||
    params.targetState === 'Withdrawn' ||
    params.targetState === 'Archived';
  if (requiresApprover && !perms.canApprovePublication) {
    return {
      state,
      result: {
        ok: false,
        code: 'PERMISSION_DENIED',
        message: `Role "${state.role}" cannot transition to ${params.targetState}. Requires Catalogue Publisher permission.`,
      },
    };
  }
  if (!requiresApprover && !perms.canSubmitReview) {
    return {
      state,
      result: {
        ok: false,
        code: 'PERMISSION_DENIED',
        message: 'Read-only users cannot submit or edit publication states.',
      },
    };
  }

  const allowed = ALLOWED_PUBLICATION_TRANSITIONS[book.publicationState];
  if (!allowed.includes(params.targetState)) {
    return {
      state,
      result: {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: `Cannot transition directly from ${book.publicationState} to ${params.targetState}.`,
      },
    };
  }

  // Exact revision + digest conflict guard (mirrors catalogueApprovalReviewClient contract)
  const authoritativeRevision = state.serverRevisionOverrides[book.id] ?? book.revision;
  if (
    params.expectedRevision !== authoritativeRevision ||
    params.expectedDigest !== book.digest
  ) {
    return {
      state,
      result: {
        ok: false,
        code: 'CONFLICT',
        message: `Revision conflict detected: preview guardRevision ${params.expectedRevision} does not match authoritative revision ${authoritativeRevision}. Reload the latest revision preview before confirming.`,
      },
    };
  }

  // Readiness check required for Approve / Publish
  if (params.targetState === 'Approved' || params.targetState === 'Published') {
    const checks = evaluatePublicationReadiness(book, state);
    const failed = checks.filter((c) => !c.passed);
    if (failed.length > 0) {
      return {
        state,
        result: {
          ok: false,
          code: 'VALIDATION_ERROR',
          message: `Publication readiness incomplete: ${failed[0].label}.`,
        },
      };
    }
  }

  const ts = nowIso();
  const nextRevision = authoritativeRevision + 1;
  const nextDigest = computeDeterministicDigest(
    `${book.id}:${nextRevision}:${params.targetState}:${book.title}`,
  );
  const updatedBook: StoreBook = {
    ...book,
    publicationState: params.targetState,
    revision: nextRevision,
    digest: nextDigest,
    updatedAt: ts,
    publishedAt: params.targetState === 'Published' ? ts : book.publishedAt,
  };

  const historyEntry = {
    id: makeId('SYN-PUB'),
    bookId: book.id,
    bookTitle: book.title,
    fromState: book.publicationState,
    toState: params.targetState,
    revision: nextRevision,
    digest: nextDigest,
    actor: state.actorName,
    role: state.role,
    note: params.note.trim() || `Transitioned to ${params.targetState}`,
    timestamp: ts,
  };

  const nextOverrides = { ...state.serverRevisionOverrides };
  delete nextOverrides[book.id];

  return {
    state: {
      ...state,
      books: state.books.map((b) => (b.id === book.id ? updatedBook : b)),
      publicationHistory: [historyEntry, ...state.publicationHistory],
      serverRevisionOverrides: nextOverrides,
      auditLogs: appendAudit(state, {
        module: 'publication',
        action: `PUBLICATION_${params.targetState.replace(/\s+/g, '_').toUpperCase()}`,
        entityType: 'StoreBook',
        entityId: book.id,
        summary: `Transitioned "${book.title}" from ${book.publicationState} to ${params.targetState} (rev ${nextRevision}).`,
        severity: params.targetState === 'Withdrawn' ? 'critical' : 'info',
      }),
    },
    result: {
      ok: true,
      message: `"${book.title}" is now ${params.targetState} (rev ${nextRevision}).`,
      data: updatedBook,
    },
  };
}

export function simulateRevisionConflict(state: BookstoreState, bookId: string): BookstoreState {
  const book = state.books.find((b) => b.id === bookId);
  if (!book) return state;
  const bumped = (state.serverRevisionOverrides[bookId] ?? book.revision) + 1;
  return {
    ...state,
    serverRevisionOverrides: {
      ...state.serverRevisionOverrides,
      [bookId]: bumped,
    },
  };
}

export function reconcileRevisionConflict(state: BookstoreState, bookId: string): BookstoreState {
  const book = state.books.find((b) => b.id === bookId);
  const serverRev = state.serverRevisionOverrides[bookId];
  if (!book || !serverRev) return state;
  const nextDigest = computeDeterministicDigest(`${book.id}:${serverRev}:reconciled:${book.title}`);
  const nextOverrides = { ...state.serverRevisionOverrides };
  delete nextOverrides[bookId];
  return {
    ...state,
    books: state.books.map((b) =>
      b.id === bookId ? { ...b, revision: serverRev, digest: nextDigest, updatedAt: nowIso() } : b,
    ),
    serverRevisionOverrides: nextOverrides,
  };
}

/* ---------------- Store Settings Mutations ---------------- */

export function updateStoreSettings(
  state: BookstoreState,
  preferences: StorePreferences,
  catalogueConfig: CatalogueConfiguration,
): { state: BookstoreState; result: ActionResult } {
  if (!getPermissionsForRole(state.role).canManageSettings) {
    return {
      state,
      result: {
        ok: false,
        code: 'PERMISSION_DENIED',
        message: 'Only Catalogue Publishers can modify store settings.',
      },
    };
  }
  if (!preferences.storeName.trim() || !preferences.supportEmail.includes('@')) {
    return {
      state,
      result: {
        ok: false,
        code: 'VALIDATION_ERROR',
        message: 'Store name and valid support email are required.',
      },
    };
  }
  return {
    state: {
      ...state,
      preferences,
      catalogueConfig,
      auditLogs: appendAudit(state, {
        module: 'settings',
        action: 'UPDATE_STORE_SETTINGS',
        entityType: 'StorePreferences',
        entityId: 'store-settings',
        summary: `Updated store preferences (${preferences.storeName}) and catalogue config.`,
        severity: 'info',
      }),
    },
    result: { ok: true, message: 'Store preferences and catalogue configuration saved.' },
  };
}

/* ---------------- Reporting & Export Preview Helpers ---------------- */

export function buildCsvPreview(headers: string[], rows: (string | number)[][]): string {
  const escapeCell = (value: string | number) => {
    const str = String(value);
    return /[",\n]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  return [headers.map(escapeCell).join(','), ...rows.map((r) => r.map(escapeCell).join(','))].join(
    '\n',
  );
}

export function getBookLowStockEditions(books: StoreBook[]): Array<{
  book: StoreBook;
  edition: BookEdition;
}> {
  const alerts: Array<{ book: StoreBook; edition: BookEdition }> = [];
  for (const book of books) {
    if (book.publicationState === 'Archived') continue;
    for (const edition of book.editions) {
      if (
        edition.format !== 'eBook' &&
        edition.active &&
        edition.reorderPoint > 0 &&
        edition.stockOnHand <= edition.reorderPoint
      ) {
        alerts.push({ book, edition });
      }
    }
  }
  return alerts;
}
