// M03.2 — Central Catalogue Database & Server-Only Publication Authority
// Transactional Firestore service supporting draft -> review -> approved -> published -> archived,
// immutable revision snapshots, append-only audit logs, and zero-leak public projections.

import {
  CatalogueContractError,
  EDITION_FORMATS,
  assertNoPrivateFields,
  computeDigest,
  isNonBookstoreProduct,
  isStaticDemoRecord,
  isValidId,
  isValidIsbn13,
  isValidIsoDate,
  isValidSha256,
  isValidSku,
  isValidSlug,
  normalizeIsbn13,
  projectPublicAuthorProfile,
  projectPublicBook,
  projectPublicEdition,
  validatePublicHttpsUrl,
  validateUniquenessAcrossCatalogue,
} from './contract.mjs';

export const CATALOGUE_COLLECTIONS = Object.freeze({
  books: 'catalogue_books',
  authors: 'catalogue_authors',
  categories: 'catalogue_categories',
  collections: 'catalogue_collections',
  revisions: 'catalogue_revisions',
  publications: 'catalogue_publications',
  auditLogs: 'catalogue_audit_logs',
  medusaLinks: 'catalogue_medusa_links',
  mutationLock: 'catalogue_mutation_lock',
});

export class CatalogueServiceError extends Error {
  constructor(code, message, httpStatus = 400, details = null) {
    super(message);
    this.name = 'CatalogueServiceError';
    this.code = code;
    this.httpStatus = httpStatus;
    this.details = details;
  }
}

function cleanString(value, { field, min = 0, max = 500, required = false }) {
  if (value === undefined || value === null || value === '') {
    if (required) {
      throw new CatalogueServiceError('validation_error', `${field} is required.`, 400);
    }
    return '';
  }
  if (typeof value !== 'string') {
    throw new CatalogueServiceError('validation_error', `${field} must be a string.`, 400);
  }
  const trimmed = value.trim();
  if (required && trimmed.length < Math.max(1, min)) {
    throw new CatalogueServiceError('validation_error', `${field} must be at least ${Math.max(1, min)} characters.`, 400);
  }
  if (trimmed.length > max) {
    throw new CatalogueServiceError('validation_error', `${field} exceeds maximum length (${max}).`, 400);
  }
  return trimmed;
}

function cleanOrder(value, fallback = 9999) {
  if (value === undefined || value === null) return fallback;
  if (!Number.isSafeInteger(value) || value < 1 || value > 9999) {
    throw new CatalogueServiceError('validation_error', 'displayOrder must be an integer between 1 and 9999.', 400);
  }
  return value;
}

function ensureNoStaticDemo(candidate, allowSyntheticRecords) {
  if (!allowSyntheticRecords && isStaticDemoRecord(candidate)) {
    throw new CatalogueServiceError(
      'synthetic_record_rejected',
      'Static demo or synthetic fixture records cannot enter the live Central Catalogue.',
      422,
    );
  }
}

export function deriveAdminCapabilities(actor, adminDoc) {
  const activeAdmin = Boolean(
    actor &&
      actor.email_verified === true &&
      adminDoc &&
      adminDoc.active === true &&
      adminDoc.role === 'admin',
  );
  if (!activeAdmin) {
    return {
      booksManager: false,
      authorsManager: false,
      categoriesManager: false,
      pricingInventoryManager: false,
      publicationApprover: false,
      storefrontPreview: false,
      auditViewer: false,
    };
  }
  const publisher = actor.cataloguePublisher === true;
  const manager = publisher || actor.catalogueManager === true;
  return {
    booksManager: manager,
    authorsManager: manager,
    categoriesManager: manager,
    pricingInventoryManager: manager,
    publicationApprover: publisher,
    storefrontPreview: manager,
    auditViewer: manager,
  };
}

// Isolated in-memory Firestore-compatible store for deterministic synthetic testing.
// Never touches production Firestore.
export function createInMemoryFirestoreAdapter(seedCollections = {}) {
  const store = new Map();

  for (const [colName, docs] of Object.entries(seedCollections)) {
    const colMap = new Map();
    for (const [id, data] of Object.entries(docs ?? {})) {
      colMap.set(id, structuredClone(data));
    }
    store.set(colName, colMap);
  }

  function getCollectionMap(name) {
    if (!store.has(name)) store.set(name, new Map());
    return store.get(name);
  }

  function makeSnap(id, data) {
    return {
      id,
      exists: data !== undefined,
      data: () => (data === undefined ? undefined : structuredClone(data)),
    };
  }

  const db = {
    collection(name) {
      return {
        __collection: name,
        doc(id) {
          return { __collection: name, __id: id };
        },
        async get() {
          const col = getCollectionMap(name);
          const docs = [];
          for (const [id, data] of col.entries()) {
            docs.push(makeSnap(id, data));
          }
          return { docs };
        },
      };
    },
    async runTransaction(work) {
      const staged = new Map();
      const deleted = new Set();

      const keyOf = (ref) => `${ref.__collection}/${ref.__id}`;

      const tx = {
        async get(ref) {
          if(ref.__id===undefined)return {docs:[...getCollectionMap(ref.__collection)].map(([id,data])=>makeSnap(id,data))};
          const key = keyOf(ref);
          if (deleted.has(key)) return makeSnap(ref.__id, undefined);
          if (staged.has(key)) return makeSnap(ref.__id, staged.get(key));
          const col = getCollectionMap(ref.__collection);
          return makeSnap(ref.__id, col.get(ref.__id));
        },
        create(ref, value) {
          const key = keyOf(ref);
          const col = getCollectionMap(ref.__collection);
          if (col.has(ref.__id) || staged.has(key)) {
            throw new Error(`Document already exists: ${key}`);
          }
          deleted.delete(key);
          staged.set(key, structuredClone(value));
        },
        set(ref, value) {
          const key = keyOf(ref);
          deleted.delete(key);
          staged.set(key, structuredClone(value));
        },
        delete(ref) {
          const key = keyOf(ref);
          staged.delete(key);
          deleted.add(key);
        },
      };

      const result = await work(tx);

      for (const key of deleted) {
        const [colName, id] = key.split('/');
        getCollectionMap(colName).delete(id);
      }
      for (const [key, value] of staged.entries()) {
        const [colName, id] = key.split('/');
        getCollectionMap(colName).set(id, value);
      }
      return result;
    },
    _dump(name) {
      const col = getCollectionMap(name);
      return Object.fromEntries([...col.entries()].map(([k, v]) => [k, structuredClone(v)]));
    },
  };

  return db;
}

export function createCatalogueRepository({
  auth,
  db,
  clock = () => new Date(),
  allowSyntheticRecords = false,
  requireExistingAdminSourceRecords = true,
}) {
  const docRef = (col, id) => db.collection(col).doc(id);

  async function listCollection(colName) {
    const snap = await db.collection(colName).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  async function verifyAdminActor(idToken, requiredPermission = 'manager') {
    if (typeof idToken !== 'string' || !idToken || idToken.length > 8192) {
      throw new CatalogueServiceError('unauthenticated', 'Valid Bearer ID token is required.', 401);
    }
    let actor;
    try {
      actor = await auth.verifyIdToken(idToken, true);
    } catch {
      throw new CatalogueServiceError('unauthenticated', 'Session token is invalid or revoked.', 401);
    }
    if (!actor || !isValidId(actor.uid) || actor.email_verified !== true) {
      throw new CatalogueServiceError('forbidden', 'Verified administrator identity is required.', 403);
    }
    const adminSnap = await db.runTransaction(async (tx) => tx.get(docRef('admins', actor.uid)));
    const adminDoc = adminSnap.exists ? adminSnap.data() : null;
    const caps = deriveAdminCapabilities(actor, adminDoc);
    if (requiredPermission === 'publisher' && !caps.publicationApprover) {
      throw new CatalogueServiceError(
        'forbidden',
        'Explicit cataloguePublisher approval authority is required for this operation.',
        403,
      );
    }
    if (requiredPermission === 'manager' && !caps.booksManager) {
      throw new CatalogueServiceError(
        'forbidden',
        'Active administrator with catalogueManager or cataloguePublisher claim is required.',
        403,
      );
    }
    return { uid: actor.uid, email: actor.email ?? '', capabilities: caps, claims: actor, requiredPermission };
  }

  // Bounded review foundation: all mutations share a transaction guard.
  async function mutate(actor, work) {
    return db.runTransaction(async tx=>{
      const guard=docRef(CATALOGUE_COLLECTIONS.mutationLock,'global');
      const lock=await tx.get(guard);
      const admin=await tx.get(docRef('admins',actor.uid));
      const caps=deriveAdminCapabilities(actor.claims,admin.exists?admin.data():null);
      if(!caps.booksManager||(actor.requiredPermission==='publisher'&&!caps.publicationApprover))
        throw new CatalogueServiceError('forbidden','Catalogue authority changed.',403);
      const result=await work(tx,caps);
      tx.set(guard,{revision:(lock.data()?.revision??0)+1,updatedAt:clock().toISOString()});
      return result;
    });
  }
  async function listInTransaction(tx,colName){
    const collection=db.collection(colName);
    const snapshot=await tx.get(typeof collection.limit==='function'?collection.limit(1001):collection);
    if(snapshot.docs.length>1000)throw new CatalogueServiceError('catalogue_capacity','Catalogue review capacity exceeded; indexed publication required.',503);
    return snapshot.docs.map(d=>({id:d.id,...d.data()}));
  }

  function makeAuditEvent({ entityType, entityId, action, fromStatus, toStatus, revisionNumber, actorUid, requestId, reason, at }) {
    const eventId = computeDigest([entityType, entityId, action, requestId]).slice(0, 32);
    return {
      eventId,
      entityType,
      entityId,
      action,
      fromStatus: fromStatus ?? null,
      toStatus: toStatus ?? null,
      revisionNumber: revisionNumber ?? null,
      actorUid,
      requestId,
      reason: cleanString(reason, { field: 'reason', max: 400 }),
      at,
    };
  }

  async function getCapabilities(idToken) {
    const actor = await verifyAdminActor(idToken, 'manager');
    return { uid: actor.uid, capabilities: actor.capabilities };
  }

  // --- Categories & Collections ---

  async function upsertCategory({ idToken, requestId, input }) {
    const actor = await verifyAdminActor(idToken, 'manager');
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid requestId is required.', 400);
    }
    if (!isValidId(input?.categoryId) || !isValidSlug(input?.slug)) {
      throw new CatalogueServiceError('validation_error', 'Valid categoryId and lowercase slug are required.', 400);
    }
    const name = cleanString(input.name, { field: 'name', min: 2, max: 80, required: true });
    const description = cleanString(input.description, { field: 'description', max: 300 });
    const parentCategoryId = input.parentCategoryId ?? null;
    if (parentCategoryId !== null && (!isValidId(parentCategoryId) || parentCategoryId === input.categoryId)) {
      throw new CatalogueServiceError('validation_error', 'Invalid parentCategoryId.', 400);
    }
    const now = clock().toISOString();
    return mutate(actor, async (tx,caps) => {
    const existingAll = await listInTransaction(tx,CATALOGUE_COLLECTIONS.categories);
    if (existingAll.some((c) => c.categoryId !== input.categoryId && c.slug === input.slug)) {
      throw new CatalogueServiceError('duplicate_slug', `Category slug "${input.slug}" is already in use.`, 409);
    }


      const ref = docRef(CATALOGUE_COLLECTIONS.categories, input.categoryId);
      const prev = await tx.get(ref);
      const record = {
        categoryId: input.categoryId,
        slug: input.slug,
        name,
        description,
        parentCategoryId,
        displayOrder: cleanOrder(input.displayOrder, 100),
        active: input.active !== false,
        createdAt: prev.exists ? prev.data().createdAt : now,
        updatedAt: now,
        updatedByUid: actor.uid,
      };
      tx.set(ref, record);
      const audit = makeAuditEvent({
        entityType: 'category',
        entityId: record.categoryId,
        action: prev.exists ? 'category_updated' : 'category_created',
        fromStatus: null,
        toStatus: null,
        revisionNumber: null,
        actorUid: actor.uid,
        requestId,
        reason: input.reason ?? 'Category saved',
        at: now,
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return record;
    });
  }

  async function upsertCollection({ idToken, requestId, input }) {
    const actor = await verifyAdminActor(idToken, 'manager');
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid requestId is required.', 400);
    }
    if (!isValidId(input?.collectionId) || !isValidSlug(input?.slug)) {
      throw new CatalogueServiceError('validation_error', 'Valid collectionId and lowercase slug are required.', 400);
    }
    const name = cleanString(input.name, { field: 'name', min: 2, max: 80, required: true });
    const description = cleanString(input.description, { field: 'description', max: 300 });
    const bookIds = Array.isArray(input.bookIds) ? [...new Set(input.bookIds)] : [];
    if (bookIds.length > 100 || bookIds.some((id) => !isValidId(id))) {
      throw new CatalogueServiceError('validation_error', 'bookIds must contain up to 100 valid book IDs.', 400);
    }
    const now = clock().toISOString();
    return mutate(actor, async (tx,caps) => {
    const existingAll = await listInTransaction(tx,CATALOGUE_COLLECTIONS.collections);
    if (existingAll.some((c) => c.collectionId !== input.collectionId && c.slug === input.slug)) {
      throw new CatalogueServiceError('duplicate_slug', `Collection slug "${input.slug}" is already in use.`, 409);
    }


      const ref = docRef(CATALOGUE_COLLECTIONS.collections, input.collectionId);
      const prev = await tx.get(ref);
      const record = {
        collectionId: input.collectionId,
        slug: input.slug,
        name,
        description,
        bookIds,
        displayOrder: cleanOrder(input.displayOrder, 100),
        active: input.active !== false,
        createdAt: prev.exists ? prev.data().createdAt : now,
        updatedAt: now,
        updatedByUid: actor.uid,
      };
      tx.set(ref, record);
      const audit = makeAuditEvent({
        entityType: 'collection',
        entityId: record.collectionId,
        action: prev.exists ? 'collection_updated' : 'collection_created',
        fromStatus: null,
        toStatus: null,
        revisionNumber: null,
        actorUid: actor.uid,
        requestId,
        reason: input.reason ?? 'Collection saved',
        at: now,
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return record;
    });
  }

  // --- Author Catalogue Profile Management ---

  async function upsertAuthorDraft({ idToken, requestId, input }) {
    const actor = await verifyAdminActor(idToken, 'manager');
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid requestId is required.', 400);
    }
    if (!isValidId(input?.authorId) || !isValidSlug(input?.slug)) {
      throw new CatalogueServiceError('validation_error', 'Valid authorId and slug are required.', 400);
    }
    ensureNoStaticDemo(
      { id: input.authorId, slug: input.slug, source: input.source, isDemo: input.isDemo },
      allowSyntheticRecords,
    );

    const displayName = cleanString(input.displayName, { field: 'displayName', min: 2, max: 100, required: true });
    const penName = cleanString(input.penName, { field: 'penName', max: 100 }) || null;
    const photoUrl = validatePublicHttpsUrl(input.photoUrl ?? '', { allowEmpty: true }) || null;
    const role = cleanString(input.role, { field: 'role', max: 100 }) || null;
    const category = cleanString(input.category, { field: 'category', max: 60 }) || null;
    const location = cleanString(input.location, { field: 'location', max: 100 }) || null;
    const bio = cleanString(input.bio, { field: 'bio', max: 1500 });
    const testimonial = cleanString(input.testimonial, { field: 'testimonial', max: 1000 }) || null;
    const featuredBookId = input.featuredBookId ?? null;
    if (featuredBookId !== null && !isValidId(featuredBookId)) {
      throw new CatalogueServiceError('validation_error', 'Invalid featuredBookId.', 400);
    }
    const featuredBookTitle = cleanString(input.featuredBookTitle, { field: 'featuredBookTitle', max: 160 }) || null;
    const displayOrder = cleanOrder(input.displayOrder, 9999);
    const showOnOurAuthors = Boolean(input.showOnOurAuthors);

    const now = clock().toISOString();
    return mutate(actor, async (tx,caps) => {
    const allAuthors = await listInTransaction(tx,CATALOGUE_COLLECTIONS.authors);
    const allBooks = await listInTransaction(tx,CATALOGUE_COLLECTIONS.books);


      if (requireExistingAdminSourceRecords) {
        const sourceAuthor = await tx.get(docRef('authors', input.authorId));
        if (!sourceAuthor.exists) {
          throw new CatalogueServiceError(
            'missing_source_author',
            `Canonical Admin/PPMS author "${input.authorId}" does not exist.`,
            404,
          );
        }
      }

      const ref = docRef(CATALOGUE_COLLECTIONS.authors, input.authorId);
      const prevSnap = await tx.get(ref);
      const prev = prevSnap.exists ? prevSnap.data() : null;
      if(prev?.status==='published')throw new CatalogueServiceError('withdraw_first','Published author must be withdrawn by a publisher before editing.',409);
      const nextRev = (prev?.currentRevision ?? 0) + 1;

      const candidate = {
        authorId: input.authorId,
        slug: input.slug,
        displayName,
        penName,
        photoUrl,
        role,
        category,
        location,
        bio,
        testimonial,
        featuredBookId,
        featuredBookTitle,
        showOnOurAuthors,
        displayOrder,
        status: 'draft',
        currentRevision: nextRev,
        publishedRevision: prev?.publishedRevision ?? null,
        publishedAt: prev?.publishedAt ?? null,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
        updatedByUid: actor.uid,
      };
      candidate.revisionDigest = computeDigest({
        authorId: candidate.authorId,
        slug: candidate.slug,
        displayName: candidate.displayName,
        penName: candidate.penName,
        photoUrl: candidate.photoUrl,
        role: candidate.role,
        category: candidate.category,
        location: candidate.location,
        bio: candidate.bio,
        testimonial: candidate.testimonial,
        featuredBookId: candidate.featuredBookId,
        featuredBookTitle: candidate.featuredBookTitle,
        showOnOurAuthors: candidate.showOnOurAuthors,
        displayOrder: candidate.displayOrder,
      });

      const mergedAuthors = [...allAuthors.filter((a) => a.authorId !== candidate.authorId), candidate];
      validateUniquenessAcrossCatalogue({ books: allBooks, authors: mergedAuthors });

      tx.set(ref, candidate);
      const revId = `author-${candidate.authorId}-r${nextRev}`;
      tx.create(docRef(CATALOGUE_COLLECTIONS.revisions, revId), {
        revisionId: revId,
        entityType: 'author',
        entityId: candidate.authorId,
        revisionNumber: nextRev,
        status: 'draft',
        snapshotDigest: candidate.revisionDigest,
        snapshot: {
          authorId: candidate.authorId,
          slug: candidate.slug,
          displayName: candidate.displayName,
          penName: candidate.penName,
          photoUrl: candidate.photoUrl,
          role: candidate.role,
          category: candidate.category,
          location: candidate.location,
          bio: candidate.bio,
          testimonial: candidate.testimonial,
          showOnOurAuthors: candidate.showOnOurAuthors,
          displayOrder: candidate.displayOrder,
        },
        actorUid: actor.uid,
        reason: input.reason ?? 'Author catalogue draft saved',
        createdAt: now,
      });

      const audit = makeAuditEvent({
        entityType: 'author',
        entityId: candidate.authorId,
        action: prev ? 'author_draft_updated' : 'author_draft_created',
        fromStatus: prev?.status ?? null,
        toStatus: 'draft',
        revisionNumber: nextRev,
        actorUid: actor.uid,
        requestId,
        reason: input.reason ?? 'Author draft saved',
        at: now,
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return candidate;
    });
  }

  async function transitionAuthorStatus({ idToken, requestId, authorId, targetStatus, expectedDigest, reason = '' }) {
    const needsPublisher = ['approved', 'published', 'archived'].includes(targetStatus);
    const actor = await verifyAdminActor(idToken, needsPublisher ? 'publisher' : 'manager');
    if (!isValidId(requestId) || !isValidId(authorId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid requestId and authorId are required.', 400);
    }

    const allowedTransitions = {
      draft: ['review', 'archived'],
      review: ['draft', 'approved', 'archived'],
      approved: ['draft', 'published', 'archived'],
      published: ['draft', 'archived'],
      archived: ['draft'],
    };

    const now = clock().toISOString();
    return mutate(actor, async (tx,caps) => {

      const ref = docRef(CATALOGUE_COLLECTIONS.authors, authorId);
      const snap = await tx.get(ref);
      if (!snap.exists) {
        throw new CatalogueServiceError('not_found', `Catalogue author "${authorId}" not found.`, 404);
      }
      const current = snap.data();
      if(current.status==='published'&&targetStatus!=='published'){
        if(!caps.publicationApprover)throw new CatalogueServiceError('forbidden','Publisher approval required for withdrawal.',403);
        const active=await listInTransaction(tx,CATALOGUE_COLLECTIONS.publications);
        if(active.some(p=>p.active===true&&p.book?.authorIds?.includes(authorId)))throw new CatalogueServiceError('linked_publication','Withdraw linked published books before withdrawing the author.',409);
      }

      const auditId = computeDigest(['author', authorId, `status_${targetStatus}`, requestId]).slice(0, 32);
      const priorAudit = await tx.get(docRef(CATALOGUE_COLLECTIONS.auditLogs, auditId));
      if (priorAudit.exists) {
        if (priorAudit.data().actorUid === actor.uid && current.status === targetStatus) {
          return current;
        }
        throw new CatalogueServiceError('request_conflict', 'Conflicting replay for requestId.', 409);
      }

      if (!allowedTransitions[current.status]?.includes(targetStatus)) {
        throw new CatalogueServiceError(
          'invalid_transition',
          `Cannot transition author from "${current.status}" directly to "${targetStatus}".`,
          409,
        );
      }
      if (['approved', 'published'].includes(targetStatus)) {
        if (!isValidSha256(expectedDigest) || expectedDigest !== current.revisionDigest) {
          throw new CatalogueServiceError(
            'digest_mismatch',
            'Author revision digest changed since review. Reload and confirm before approval/publication.',
            409,
          );
        }
      }

      const updated = {
        ...current,
        status: targetStatus,
        publishedRevision:
          targetStatus === 'published'
            ? current.currentRevision
            : targetStatus === 'archived'
              ? null
              : current.publishedRevision,
        publishedAt:
          targetStatus === 'published'
            ? now
            : targetStatus === 'archived'
              ? null
              : current.publishedAt,
        updatedAt: now,
        updatedByUid: actor.uid,
      };
      tx.set(ref, updated);

      const revId = `author-${authorId}-r${current.currentRevision}-${targetStatus}-${auditId}`;
      tx.create(docRef(CATALOGUE_COLLECTIONS.revisions, revId), {
        revisionId: revId,
        entityType: 'author',
        entityId: authorId,
        revisionNumber: current.currentRevision,
        status: targetStatus,
        snapshotDigest: current.revisionDigest,
        snapshot: {
          authorId: updated.authorId,
          slug: updated.slug,
          displayName: updated.displayName,
          showOnOurAuthors: updated.showOnOurAuthors,
        },
        actorUid: actor.uid,
        reason: cleanString(reason, { field: 'reason', max: 400 }),
        createdAt: now,
      });

      const audit = makeAuditEvent({
        entityType: 'author',
        entityId: authorId,
        action: `status_${targetStatus}`,
        fromStatus: current.status,
        toStatus: targetStatus,
        revisionNumber: current.currentRevision,
        actorUid: actor.uid,
        requestId,
        reason: reason || `Author transitioned to ${targetStatus}`,
        at: now,
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return updated;
    });
  }

  // --- Book & Edition Catalogue Management ---

  async function upsertBookDraft({ idToken, requestId, input }) {
    const actor = await verifyAdminActor(idToken, 'manager');
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid requestId is required.', 400);
    }
    if (!isValidId(input?.bookId) || !isValidId(input?.projectId) || !isValidSlug(input?.slug)) {
      throw new CatalogueServiceError('validation_error', 'Valid bookId, projectId, and slug are required.', 400);
    }
    ensureNoStaticDemo(
      { id: input.bookId, slug: input.slug, source: input.source, isDemo: input.isDemo },
      allowSyntheticRecords,
    );
    if (isNonBookstoreProduct({ productClass: input.productClass, handle: input.slug, tags: input.tags })) {
      throw new CatalogueServiceError(
        'non_bookstore_product',
        'Publishing plans and service packages cannot be registered as bookstore books.',
        422,
      );
    }

    const title = cleanString(input.title, { field: 'title', min: 1, max: 160, required: true });
    const subtitle = cleanString(input.subtitle, { field: 'subtitle', max: 200 }) || null;
    const synopsis = cleanString(input.synopsis, { field: 'synopsis', min: 10, max: 3000, required: true });
    const language = cleanString(input.language ?? 'English', { field: 'language', min: 2, max: 60, required: true });
    const pageCount = input.pageCount === undefined || input.pageCount === null ? null : input.pageCount;
    if (pageCount !== null && (!Number.isSafeInteger(pageCount) || pageCount < 1 || pageCount > 10000)) {
      throw new CatalogueServiceError('validation_error', 'pageCount must be an integer between 1 and 10000.', 400);
    }
    const publicationDate = input.publicationDate ?? null;
    if (publicationDate !== null && !isValidIsoDate(publicationDate)) {
      throw new CatalogueServiceError('validation_error', 'publicationDate must be YYYY-MM-DD.', 400);
    }
    const coverImageUrl = validatePublicHttpsUrl(input.coverImageUrl ?? '', { allowEmpty: true }) || null;

    const authorIds = Array.isArray(input.authorIds) ? [...new Set(input.authorIds)] : [];
    if (authorIds.length === 0 || authorIds.length > 10 || authorIds.some((id) => !isValidId(id))) {
      throw new CatalogueServiceError('validation_error', 'Book requires 1 to 10 valid authorIds.', 400);
    }
    const categorySlugs = Array.isArray(input.categorySlugs) ? [...new Set(input.categorySlugs)] : [];
    if (categorySlugs.length > 10 || categorySlugs.some((s) => !isValidSlug(s))) {
      throw new CatalogueServiceError('validation_error', 'categorySlugs must contain up to 10 valid slugs.', 400);
    }
    const collectionSlugs = Array.isArray(input.collectionSlugs) ? [...new Set(input.collectionSlugs)] : [];
    if (collectionSlugs.length > 10 || collectionSlugs.some((s) => !isValidSlug(s))) {
      throw new CatalogueServiceError('validation_error', 'collectionSlugs must contain up to 10 valid slugs.', 400);
    }

    const rawEditions = Array.isArray(input.editions) ? input.editions : [];
    if (rawEditions.length === 0 || rawEditions.length > 10) {
      throw new CatalogueServiceError('validation_error', 'Book requires 1 to 10 editions.', 400);
    }
    const editions = rawEditions.map((ed) => {
      if (!isValidId(ed?.editionId) || !EDITION_FORMATS.includes(ed?.format)) {
        throw new CatalogueServiceError('validation_error', 'Each edition requires a valid editionId and format.', 400);
      }
      const isbn13 = normalizeIsbn13(ed.isbn13 ?? '');
      if (!isValidIsbn13(isbn13)) {
        throw new CatalogueServiceError(
          'invalid_isbn',
          `Edition "${ed.editionId}" requires a valid checksummed ISBN-13.`,
          400,
        );
      }
      if (ed.sku !== undefined && ed.sku !== null && ed.sku !== '' && !isValidSku(ed.sku)) {
        throw new CatalogueServiceError('invalid_sku', `Edition "${ed.editionId}" has an invalid SKU.`, 400);
      }
      if (isNonBookstoreProduct({ sku: ed.sku, productClass: ed.productClass })) {
        throw new CatalogueServiceError(
          'non_bookstore_product',
          `Edition "${ed.editionId}" uses a publishing-plan SKU or product class.`,
          422,
        );
      }
      return {
        editionId: ed.editionId,
        format: ed.format,
        language: cleanString(ed.language ?? language, { field: 'edition.language', min: 2, max: 60, required: true }),
        isbn13,
        sku: ed.sku || null,
        medusaProductId: ed.medusaProductId ?? null,
        medusaVariantId: ed.medusaVariantId ?? null,
      };
    });

    const now = clock().toISOString();
    return mutate(actor, async (tx,caps) => {
    const allBooks = await listInTransaction(tx,CATALOGUE_COLLECTIONS.books);
    const allAuthors = await listInTransaction(tx,CATALOGUE_COLLECTIONS.authors);


      if (requireExistingAdminSourceRecords) {
        const projectSnap = await tx.get(docRef('projects', input.projectId));
        if (!projectSnap.exists) {
          throw new CatalogueServiceError(
            'missing_source_project',
            `Linked publishing project "${input.projectId}" does not exist.`,
            404,
          );
        }
        const project = projectSnap.data();
        if (project.bookId && project.bookId !== input.bookId) {
          throw new CatalogueServiceError(
            'project_book_mismatch',
            `Project "${input.projectId}" is bound to bookId "${project.bookId}", not "${input.bookId}".`,
            409,
          );
        }
      }

      for (const aId of authorIds) {
        const catAuthor = await tx.get(docRef(CATALOGUE_COLLECTIONS.authors, aId));
        if (!catAuthor.exists) {
          throw new CatalogueServiceError(
            'missing_catalogue_author',
            `Catalogue author profile "${aId}" must exist before linking to a book.`,
            400,
          );
        }
      }

      const ref = docRef(CATALOGUE_COLLECTIONS.books, input.bookId);
      const prevSnap = await tx.get(ref);
      const prev = prevSnap.exists ? prevSnap.data() : null;
      if(prev?.status==='published')throw new CatalogueServiceError('withdraw_first','Published book must be withdrawn by a publisher before editing.',409);
      const nextRev = (prev?.currentRevision ?? 0) + 1;

      const candidate = {
        bookId: input.bookId,
        projectId: input.projectId,
        slug: input.slug,
        title,
        subtitle,
        synopsis,
        language,
        pageCount,
        publicationDate,
        coverImageUrl,
        authorIds,
        categorySlugs,
        collectionSlugs,
        editions,
        featured: Boolean(input.featured),
        displayOrder: cleanOrder(input.displayOrder, 9999),
        status: 'draft',
        currentRevision: nextRev,
        publishedRevision: prev?.publishedRevision ?? null,
        publishedAt: prev?.publishedAt ?? null,
        createdAt: prev?.createdAt ?? now,
        updatedAt: now,
        updatedByUid: actor.uid,
      };
      candidate.revisionDigest = computeDigest({
        bookId: candidate.bookId,
        projectId: candidate.projectId,
        slug: candidate.slug,
        title: candidate.title,
        subtitle: candidate.subtitle,
        synopsis: candidate.synopsis,
        language: candidate.language,
        pageCount: candidate.pageCount,
        publicationDate: candidate.publicationDate,
        coverImageUrl: candidate.coverImageUrl,
        authorIds: candidate.authorIds,
        categorySlugs: candidate.categorySlugs,
        collectionSlugs: candidate.collectionSlugs,
        editions: candidate.editions,
        featured: candidate.featured,
        displayOrder: candidate.displayOrder,
      });

      const mergedBooks = [...allBooks.filter((b) => b.bookId !== candidate.bookId), candidate];
      validateUniquenessAcrossCatalogue({ books: mergedBooks, authors: allAuthors });

      tx.set(ref, candidate);
      const revId = `book-${candidate.bookId}-r${nextRev}`;
      tx.create(docRef(CATALOGUE_COLLECTIONS.revisions, revId), {
        revisionId: revId,
        entityType: 'book',
        entityId: candidate.bookId,
        revisionNumber: nextRev,
        status: 'draft',
        snapshotDigest: candidate.revisionDigest,
        snapshot: {
          bookId: candidate.bookId,
          projectId: candidate.projectId,
          slug: candidate.slug,
          title: candidate.title,
          editions: candidate.editions,
          authorIds: candidate.authorIds,
          categorySlugs: candidate.categorySlugs,
          collectionSlugs: candidate.collectionSlugs,
        },
        actorUid: actor.uid,
        reason: input.reason ?? 'Book catalogue draft saved',
        createdAt: now,
      });

      const audit = makeAuditEvent({
        entityType: 'book',
        entityId: candidate.bookId,
        action: prev ? 'book_draft_updated' : 'book_draft_created',
        fromStatus: prev?.status ?? null,
        toStatus: 'draft',
        revisionNumber: nextRev,
        actorUid: actor.uid,
        requestId,
        reason: input.reason ?? 'Book draft saved',
        at: now,
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return candidate;
    });
  }

  // --- Medusa Commerce Binding Storage ---

  async function saveMedusaEditionLink({ idToken, requestId, link }) {
    const actor = await verifyAdminActor(idToken, 'manager');
    if (!isValidId(requestId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid requestId is required.', 400);
    }
    if (!link || !isValidId(link.bookId) || !isValidId(link.editionId) || !isValidId(link.projectId)) {
      throw new CatalogueServiceError('validation_error', 'Valid bookId, editionId, and projectId are required.', 400);
    }
    if (!isValidId(link.medusaProductId) || !isValidId(link.medusaVariantId) || !isValidSku(link.sku)) {
      throw new CatalogueServiceError('validation_error', 'Valid medusaProductId, medusaVariantId, and SKU are required.', 400);
    }
    if (!EDITION_FORMATS.includes(link.format) || !isValidIsbn13(link.isbn13)) {
      throw new CatalogueServiceError('validation_error', 'Valid edition format and ISBN-13 are required.', 400);
    }
    if (link.currency !== 'INR' || !Number.isSafeInteger(link.priceMinor) || link.priceMinor <= 0) {
      throw new CatalogueServiceError('validation_error', 'Authoritative INR priceMinor (positive integer paise) is required.', 400);
    }
    if (link.productClass !== 'bookstore_edition' || isNonBookstoreProduct(link)) {
      throw new CatalogueServiceError(
        'non_bookstore_product',
        'Only bookstore_edition Medusa variants may be bound to catalogue editions.',
        422,
      );
    }
    ensureNoStaticDemo(
      { id: link.medusaProductId, handle: link.medusaHandle, metadata: link.metadata },
      allowSyntheticRecords,
    );

    const now = clock().toISOString();
    return mutate(actor, async (tx,caps) => {
    const existingLinks = await listInTransaction(tx,CATALOGUE_COLLECTIONS.medusaLinks);
    for (const other of existingLinks) {
      if (other.editionId === link.editionId) continue;
      if (other.medusaVariantId === link.medusaVariantId) {
        throw new CatalogueServiceError('duplicate_medusa_variant', `Variant "${link.medusaVariantId}" is already bound to ${other.editionId}.`, 409);
      }
      if (other.sku === link.sku) {
        throw new CatalogueServiceError('duplicate_sku', `SKU "${link.sku}" is already bound to ${other.editionId}.`, 409);
      }
      if (normalizeIsbn13(other.isbn13) === normalizeIsbn13(link.isbn13)) {
        throw new CatalogueServiceError('duplicate_isbn', `ISBN-13 "${link.isbn13}" is already bound to ${other.editionId}.`, 409);
      }
    }


      const bookRef = docRef(CATALOGUE_COLLECTIONS.books, link.bookId);
      const bookSnap = await tx.get(bookRef);
      if (!bookSnap.exists) {
        throw new CatalogueServiceError('not_found', `Catalogue book "${link.bookId}" not found.`, 404);
      }
      const book = bookSnap.data();
      if(book.projectId!==link.projectId)throw new CatalogueServiceError('project_book_mismatch','Commerce link project does not match book.',409);
      const matchedEdition = book.editions.find((e) => e.editionId === link.editionId);
      if (!matchedEdition) {
        throw new CatalogueServiceError('not_found', `Edition "${link.editionId}" not found on book "${link.bookId}".`, 404);
      }
      if (matchedEdition.format !== link.format) {
        throw new CatalogueServiceError('format_mismatch', `Edition format "${matchedEdition.format}" does not match Medusa format "${link.format}".`, 409);
      }
      if (normalizeIsbn13(matchedEdition.isbn13) !== normalizeIsbn13(link.isbn13)) {
        throw new CatalogueServiceError('isbn_mismatch', 'Edition ISBN-13 does not match Medusa variant ISBN-13.', 409);
      }

      const ref = docRef(CATALOGUE_COLLECTIONS.medusaLinks, link.editionId);
      const prevSnap = await tx.get(ref);
      if(prevSnap.exists&&prevSnap.data().bookId!==link.bookId)throw new CatalogueServiceError('edition_owner_mismatch','Edition link belongs to a different book.',409);
      const pubRef = docRef(CATALOGUE_COLLECTIONS.publications, link.bookId);
      const pubSnap = await tx.get(pubRef);
      const mrpMinor =
        Number.isSafeInteger(link.mrpMinor) && link.mrpMinor >= link.priceMinor ? link.mrpMinor : link.priceMinor;

      const record = {
        editionId: link.editionId,
        bookId: link.bookId,
        projectId: link.projectId,
        format: link.format,
        isbn13: normalizeIsbn13(link.isbn13),
        sku: link.sku,
        medusaProductId: link.medusaProductId,
        medusaVariantId: link.medusaVariantId,
        productClass: 'bookstore_edition',
        currency: 'INR',
        priceMinor: link.priceMinor,
        mrpMinor,
        manageInventory: link.format === 'ebook' ? false : link.manageInventory !== false,
        allowBackorder: Boolean(link.allowBackorder),
        inventoryQuantity:
          link.format === 'ebook'
            ? null
            : Number.isSafeInteger(link.inventoryQuantity)
              ? Math.max(0, link.inventoryQuantity)
              : 0,
        active: link.active !== false,
        syncedAt: now,
        createdAt: prevSnap.exists ? prevSnap.data().createdAt : now,
        updatedAt: now,
        updatedByUid: actor.uid,
      };
      record.commerceDigest = computeDigest({
        sku: record.sku,
        medusaProductId: record.medusaProductId,
        medusaVariantId: record.medusaVariantId,
        priceMinor: record.priceMinor,
        mrpMinor: record.mrpMinor,
        inventoryQuantity: record.inventoryQuantity,
        active: record.active,
      });

      tx.set(ref, record);

      // Refresh already-published projection commerce fields atomically if book is live
      if (pubSnap.exists && pubSnap.data().active === true) {
        const pub = pubSnap.data();
        const updatedEditions = pub.book.editions.map((ed) =>
          ed.editionId === link.editionId
            ? projectPublicEdition(matchedEdition, record, book.slug)
            : ed,
        );
        const nextPublicBook = { ...pub.book, editions: updatedEditions };
        assertNoPrivateFields(nextPublicBook);
        tx.set(pubRef, {
          ...pub,
          book: nextPublicBook,
          projectionDigest: computeDigest(nextPublicBook),
          updatedAt: now,
        });
      }

      const audit = makeAuditEvent({
        entityType: 'medusa_link',
        entityId: link.editionId,
        action: prevSnap.exists ? 'medusa_link_synced' : 'medusa_link_created',
        fromStatus: null,
        toStatus: null,
        revisionNumber: book.currentRevision,
        actorUid: actor.uid,
        requestId,
        reason: link.reason ?? 'Medusa commerce variant linked/synced',
        at: now,
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return record;
    });
  }

  // --- Book Lifecycle Transitions & Server-Only Publication ---

  async function transitionBookStatus({ idToken, requestId, bookId, targetStatus, expectedDigest, reason = '' }) {
    const needsPublisher = ['approved', 'published', 'archived'].includes(targetStatus);
    const actor = await verifyAdminActor(idToken, needsPublisher ? 'publisher' : 'manager');
    if (!isValidId(requestId) || !isValidId(bookId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid requestId and bookId are required.', 400);
    }

    const allowedTransitions = {
      draft: ['review', 'archived'],
      review: ['draft', 'approved', 'archived'],
      approved: ['draft', 'published', 'archived'],
      published: ['draft', 'archived'],
      archived: ['draft'],
    };

    const now = clock().toISOString();
    return mutate(actor, async (tx,caps) => {

      const bookRef = docRef(CATALOGUE_COLLECTIONS.books, bookId);
      const bookSnap = await tx.get(bookRef);
      if (!bookSnap.exists) {
        throw new CatalogueServiceError('not_found', `Catalogue book "${bookId}" not found.`, 404);
      }
      const current = bookSnap.data();
      if(current.status==='published'&&targetStatus!=='published'&&!caps.publicationApprover)
        throw new CatalogueServiceError('forbidden','Publisher approval required for withdrawal.',403);

      const auditId = computeDigest(['book', bookId, `status_${targetStatus}`, requestId]).slice(0, 32);
      const priorAudit = await tx.get(docRef(CATALOGUE_COLLECTIONS.auditLogs, auditId));
      if (priorAudit.exists) {
        if (priorAudit.data().actorUid === actor.uid && current.status === targetStatus) {
          return current;
        }
        throw new CatalogueServiceError('request_conflict', 'Conflicting replay for requestId.', 409);
      }

      if (!allowedTransitions[current.status]?.includes(targetStatus)) {
        throw new CatalogueServiceError(
          'invalid_transition',
          `Cannot transition book from "${current.status}" directly to "${targetStatus}".`,
          409,
        );
      }

      if (['approved', 'published'].includes(targetStatus)) {
        if (!isValidSha256(expectedDigest) || expectedDigest !== current.revisionDigest) {
          throw new CatalogueServiceError(
            'digest_mismatch',
            'Book revision digest changed since review. Reload and confirm before approval/publication.',
            409,
          );
        }
      }

      const pubRef = docRef(CATALOGUE_COLLECTIONS.publications, bookId);
      let projectedPublicBook = null;

      if (targetStatus === 'published') {
        const linkedAuthors = [];
        for (const aId of current.authorIds) {
          const aSnap = await tx.get(docRef(CATALOGUE_COLLECTIONS.authors, aId));
          if (!aSnap.exists || aSnap.data().status !== 'published') {
            throw new CatalogueServiceError(
              'author_not_published',
              `Author "${aId}" must be explicitly published before publishing book "${bookId}".`,
              409,
            );
          }
          linkedAuthors.push(aSnap.data());
        }

        const projectedEditions = [];
        for (const ed of current.editions) {
          const linkSnap = await tx.get(docRef(CATALOGUE_COLLECTIONS.medusaLinks, ed.editionId));
          if (!linkSnap.exists) {
            throw new CatalogueServiceError(
              'missing_medusa_binding',
              `Edition "${ed.editionId}" requires a verified Medusa product/variant link before publication.`,
              409,
            );
          }
          const link=linkSnap.data();
          if(link.bookId!==bookId||link.projectId!==current.projectId||link.editionId!==ed.editionId||link.format!==ed.format||
             normalizeIsbn13(link.isbn13)!==normalizeIsbn13(ed.isbn13)||link.active!==true)
            throw new CatalogueServiceError('commerce_binding_mismatch','Edition commerce binding requires reconciliation.',409);
          projectedEditions.push(projectPublicEdition(ed, link, current.slug));
        }

        const nextBookForProjection = {
          ...current,
          status: 'published',
          publishedRevision: current.currentRevision,
          publishedAt: now,
        };
        projectedPublicBook = projectPublicBook(nextBookForProjection, linkedAuthors, projectedEditions);

        tx.set(pubRef, {
          bookId,
          slug: current.slug,
          active: true,
          withdrawnAt: null,
          publishedRevision: current.currentRevision,
          publishedAt: now,
          book: projectedPublicBook,
          projectionDigest: computeDigest(projectedPublicBook),
          updatedAt: now,
        });
      } else if (current.status === 'published' && (targetStatus === 'archived' || targetStatus === 'draft')) {
        // Immediate safe withdrawal: clear active publication projection immediately
        tx.set(pubRef, {
          bookId,
          slug: current.slug,
          active: false,
          withdrawnAt: now,
          publishedRevision: current.publishedRevision,
          publishedAt: current.publishedAt,
          book: null,
          projectionDigest: computeDigest({ bookId, active: false, withdrawnAt: now }),
          updatedAt: now,
        });
      }

      const updated = {
        ...current,
        status: targetStatus,
        publishedRevision:
          targetStatus === 'published'
            ? current.currentRevision
            : targetStatus === 'archived'
              ? null
              : current.publishedRevision,
        publishedAt:
          targetStatus === 'published'
            ? now
            : targetStatus === 'archived'
              ? null
              : current.publishedAt,
        updatedAt: now,
        updatedByUid: actor.uid,
      };
      tx.set(bookRef, updated);

      const revId = `book-${bookId}-r${current.currentRevision}-${targetStatus}-${auditId}`;
      tx.create(docRef(CATALOGUE_COLLECTIONS.revisions, revId), {
        revisionId: revId,
        entityType: 'book',
        entityId: bookId,
        revisionNumber: current.currentRevision,
        status: targetStatus,
        snapshotDigest: current.revisionDigest,
        snapshot: {
          bookId: updated.bookId,
          slug: updated.slug,
          title: updated.title,
          status: targetStatus,
          publishedRevision: updated.publishedRevision,
        },
        actorUid: actor.uid,
        reason: cleanString(reason, { field: 'reason', max: 400 }),
        createdAt: now,
      });

      const audit = makeAuditEvent({
        entityType: 'book',
        entityId: bookId,
        action: current.status === 'published' && targetStatus !== 'published' ? 'publication_withdrawn' : `status_${targetStatus}`,
        fromStatus: current.status,
        toStatus: targetStatus,
        revisionNumber: current.currentRevision,
        actorUid: actor.uid,
        requestId,
        reason: reason || `Book transitioned to ${targetStatus}`,
        at: now,
      });
      tx.create(docRef(CATALOGUE_COLLECTIONS.auditLogs, audit.eventId), audit);
      return { book: updated, publication: projectedPublicBook };
    });
  }

  // --- Authorized Storefront Preview (M03.6) ---

  async function previewBook({ idToken, bookId }) {
    await verifyAdminActor(idToken, 'manager');
    if (!isValidId(bookId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid bookId is required.', 400);
    }
    const book = (await listCollection(CATALOGUE_COLLECTIONS.books)).find((b) => b.bookId === bookId);
    if (!book) {
      throw new CatalogueServiceError('not_found', `Catalogue book "${bookId}" not found.`, 404);
    }
    const allAuthors = await listCollection(CATALOGUE_COLLECTIONS.authors);
    const allLinks = await listCollection(CATALOGUE_COLLECTIONS.medusaLinks);
    const authors = book.authorIds
      .map((id) => allAuthors.find((a) => a.authorId === id))
      .filter(Boolean);

    const editions = [];
    const warnings = [];
    for (const ed of book.editions) {
      const link = allLinks.find((l) => l.editionId === ed.editionId);
      if (!link) {
        warnings.push(`Edition ${ed.editionId} (${ed.format}) is not linked to a Medusa variant yet.`);
        continue;
      }
      editions.push(projectPublicEdition(ed, link, book.slug));
    }
    for (const author of authors) {
      if (author.status !== 'published') {
        warnings.push(`Author ${author.displayName} (${author.authorId}) is currently "${author.status}" (must be published before release).`);
      }
    }

    const previewProjection =
      editions.length > 0
        ? projectPublicBook(
            {
              ...book,
              status: 'published',
              publishedRevision: book.currentRevision,
              publishedAt: book.publishedAt ?? clock().toISOString(),
            },
            authors,
            editions,
          )
        : null;

    return {
      isPreview: true,
      actualStatus: book.status,
      currentRevision: book.currentRevision,
      revisionDigest: book.revisionDigest,
      readyToPublish: book.status === 'approved' && warnings.length === 0 && Boolean(previewProjection),
      warnings,
      preview: previewProjection,
    };
  }

  // --- Public Read Queries (Server-Side Projections Only) ---

  async function readPublishedBooks() {
    return db.runTransaction(async tx=>{
      const pubs=await listInTransaction(tx,CATALOGUE_COLLECTIONS.publications);
      const authors=await listInTransaction(tx,CATALOGUE_COLLECTIONS.authors);
      const books=await listInTransaction(tx,CATALOGUE_COLLECTIONS.books);
      const items=[];
      for(const p of pubs){
        if(p.active!==true||!p.book||p.book.bookId!==p.bookId)continue;
        const book=books.find(b=>b.bookId===p.bookId);
        if(!book||book.status!=='published'||book.publishedRevision!==p.publishedRevision||
          !Array.isArray(p.book.authorIds)||p.book.authorIds.length===0||
          p.book.authorIds.some(id=>!authors.some(a=>a.authorId===id&&a.status==='published')))continue;
        if(p.projectionDigest!==computeDigest(p.book))throw new CatalogueServiceError('projection_integrity','Publication digest mismatch.',503);
        assertNoPrivateFields(p.book);
        items.push(p.book);
      }
      return items;
    });
  }

  async function readPublishedAuthors() {
    const authors = await listCollection(CATALOGUE_COLLECTIONS.authors);
    const publishedBooks = await readPublishedBooks();
    const publishedAuthors = authors
      .filter((a) => a.status === 'published' && a.showOnOurAuthors === true)
      .sort((a, b) => (a.displayOrder - b.displayOrder) || a.displayName.localeCompare(b.displayName));

    return publishedAuthors.map((author) => {
      const linkedBooks = publishedBooks.filter((b) => b.authorIds.includes(author.authorId));
      return projectPublicAuthorProfile(author, linkedBooks);
    });
  }

  async function readActiveCategories() {
    const categories = await listCollection(CATALOGUE_COLLECTIONS.categories);
    const books = await readPublishedBooks();
    return categories
      .filter((c) => c.active === true)
      .sort((a, b) => (a.displayOrder - b.displayOrder) || a.name.localeCompare(b.name))
      .map((c) => ({
        categoryId: c.categoryId,
        slug: c.slug,
        name: c.name,
        description: c.description ?? '',
        parentCategoryId: c.parentCategoryId ?? null,
        displayOrder: c.displayOrder,
        publishedBookCount: books.filter((b) => b.categories.includes(c.slug)).length,
      }));
  }

  async function readActiveCollections() {
    const cols = await listCollection(CATALOGUE_COLLECTIONS.collections);
    const books = await readPublishedBooks();
    const publishedBookIdSet = new Set(books.map((b) => b.bookId));
    return cols
      .filter((c) => c.active === true)
      .sort((a, b) => (a.displayOrder - b.displayOrder) || a.name.localeCompare(b.name))
      .map((c) => {
        const liveIds = (c.bookIds ?? []).filter((id) => publishedBookIdSet.has(id));
        return {
          collectionId: c.collectionId,
          slug: c.slug,
          name: c.name,
          description: c.description ?? '',
          displayOrder: c.displayOrder,
          bookIds: liveIds,
          publishedBookCount: liveIds.length,
        };
      });
  }

  // --- Admin Listing & Audit Read Queries ---

  async function adminListBooks(idToken) {
    await verifyAdminActor(idToken, 'manager');
    return listCollection(CATALOGUE_COLLECTIONS.books);
  }

  async function adminListAuthors(idToken) {
    await verifyAdminActor(idToken, 'manager');
    return listCollection(CATALOGUE_COLLECTIONS.authors);
  }

  async function adminListAuditLogs(idToken, { entityId = null, limit = 50 } = {}) {
    await verifyAdminActor(idToken, 'manager');
    const safeLimit = Math.max(1, Math.min(200, Number.isSafeInteger(limit) ? limit : 50));
    const logs = await listCollection(CATALOGUE_COLLECTIONS.auditLogs);
    return logs
      .filter((e) => !entityId || e.entityId === entityId)
      .sort((a, b) => String(b.at).localeCompare(String(a.at)))
      .slice(0, safeLimit);
  }

  async function adminListRevisions(idToken, entityId) {
    await verifyAdminActor(idToken, 'manager');
    if (!isValidId(entityId)) {
      throw new CatalogueServiceError('invalid_request', 'Valid entityId is required.', 400);
    }
    const revs = await listCollection(CATALOGUE_COLLECTIONS.revisions);
    return revs
      .filter((r) => r.entityId === entityId)
      .sort((a, b) => (b.revisionNumber - a.revisionNumber) || String(b.createdAt).localeCompare(String(a.createdAt)));
  }

  return {
    collections: CATALOGUE_COLLECTIONS,
    getCapabilities,
    upsertCategory,
    upsertCollection,
    upsertAuthorDraft,
    transitionAuthorStatus,
    upsertBookDraft,
    transitionBookStatus,
    saveMedusaEditionLink,
    previewBook,
    readPublishedBooks,
    readPublishedAuthors,
    readActiveCategories,
    readActiveCollections,
    adminListBooks,
    adminListAuthors,
    adminListAuditLogs,
    adminListRevisions,
  };
}
