export type BookstoreSectionId =
  | 'overview'
  | 'books'
  | 'authors'
  | 'categories'
  | 'inventory'
  | 'orders'
  | 'customers'
  | 'discounts'
  | 'shipping'
  | 'storefront'
  | 'publication'
  | 'reports'
  | 'settings';

export type BookstoreNavGroup =
  | 'Operations'
  | 'Catalogue'
  | 'Fulfillment & Growth'
  | 'Governance';

export interface BookstoreSectionMeta {
  id: BookstoreSectionId;
  label: string;
  title: string;
  subtitle: string;
  group: BookstoreNavGroup;
}

export type BookstoreRole =
  | 'catalogue_publisher'
  | 'catalogue_manager'
  | 'read_only_viewer';

export interface BookstorePermissions {
  canManageBooks: boolean;
  canManageAuthors: boolean;
  canManageCategories: boolean;
  canManageInventory: boolean;
  canManageOrders: boolean;
  canManageCustomers: boolean;
  canManageDiscounts: boolean;
  canManageShipping: boolean;
  canManageStorefront: boolean;
  canSubmitReview: boolean;
  canApprovePublication: boolean;
  canWithdrawPublication: boolean;
  canManageSettings: boolean;
  canExportReports: boolean;
}

export type PublicationState =
  | 'Draft'
  | 'In Review'
  | 'Approved'
  | 'Published'
  | 'Withdrawn'
  | 'Archived';

export type EditionFormat = 'Paperback' | 'Hardcover' | 'eBook';

export type CoverPalette = 'navy' | 'copper' | 'slate' | 'forest' | 'plum' | 'sand';

export interface BookEdition {
  id: string;
  format: EditionFormat;
  isbn13: string;
  sku: string;
  mrpPaise: number;
  salePricePaise: number;
  stockOnHand: number;
  reservedQty: number;
  reorderPoint: number;
  weightGrams: number;
  pages: number;
  medusaVariantId: string;
  inventoryItemId?: string;
  active: boolean;
}

export interface StoreBook {
  id: string;
  slug: string;
  title: string;
  subtitle: string;
  description: string;
  authorIds: string[];
  categoryId: string;
  collectionIds: string[];
  language: string;
  genre: string;
  imprint: string;
  coverPalette: CoverPalette;
  coverTagline: string;
  coverImageUrl?: string;
  publishingProjectId: string;
  publicationState: PublicationState;
  revision: number;
  digest: string;
  editions: BookEdition[];
  unitsSold30d: number;
  revenue30dPaise: number;
  featured: boolean;
  newArrival: boolean;
  bestseller: boolean;
  updatedAt: string;
  publishedAt?: string;
}

export interface CatalogueAuthor {
  id: string;
  name: string;
  slug: string;
  roleTitle: string;
  city: string;
  biography: string;
  photoPalette: CoverPalette;
  initials: string;
  awards: string;
  publicVisible: boolean;
  featured: boolean;
  linkedBookIds: string[];
  updatedAt: string;
}

export interface StoreCategory {
  id: string;
  name: string;
  slug: string;
  parentId: string | null;
  description: string;
  visible: boolean;
  order: number;
}

export interface StoreCollection {
  id: string;
  title: string;
  slug: string;
  description: string;
  bookIds: string[];
  featured: boolean;
  visible: boolean;
  order: number;
}

export interface StockLocation {
  id: string;
  code: string;
  name: string;
  city: string;
  state: string;
  primary: boolean;
  active: boolean;
}

export interface InventoryAllocation {
  id: string;
  bookId: string;
  editionId: string;
  locationId: string;
  available: number;
  reserved: number;
  reorderThreshold: number;
  binCode: string;
  medusaInventoryItemId?: string;
  updatedAt: string;
}

export type InventoryMovementType =
  | 'Inward Restock'
  | 'Order Dispatch'
  | 'Reservation'
  | 'Release Reserve'
  | 'Damage Write-Off'
  | 'Audit Recount';

export interface InventoryMovement {
  id: string;
  bookId: string;
  editionId: string;
  locationId: string;
  type: InventoryMovementType;
  delta: number;
  resultingAvailable: number;
  reference: string;
  note: string;
  actor: string;
  createdAt: string;
}

export type PaymentStatus = 'Paid' | 'Pending' | 'Partially Refunded' | 'Refunded';
export type PhysicalFulfillmentStatus =
  | 'Not Applicable'
  | 'Unfulfilled'
  | 'Packed'
  | 'Dispatched'
  | 'Delivered'
  | 'Cancelled';
export type DigitalFulfillmentStatus =
  | 'Not Applicable'
  | 'Pending Issue'
  | 'Access Issued'
  | 'Revoked';

export interface OrderLineItem {
  id: string;
  bookId: string;
  bookTitle: string;
  editionId: string;
  format: EditionFormat;
  sku: string;
  quantity: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface RefundRequest {
  id: string;
  reason: string;
  amountPaise: number;
  status: 'Requested' | 'Approved' | 'Rejected';
  requestedAt: string;
  resolvedAt?: string;
}

export interface StoreOrder {
  id: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerEmail: string;
  createdAt: string;
  items: OrderLineItem[];
  subtotalPaise: number;
  discountPaise: number;
  shippingPaise: number;
  totalPaise: number;
  couponCode?: string;
  paymentStatus: PaymentStatus;
  paymentMethod: string;
  physicalStatus: PhysicalFulfillmentStatus;
  digitalStatus: DigitalFulfillmentStatus;
  shippingAddressSummary: string;
  courierName?: string;
  trackingNumber?: string;
  dispatchedAt?: string;
  deliveredAt?: string;
  digitalLicenseKey?: string;
  digitalIssuedAt?: string;
  cancelledAt?: string;
  cancelReason?: string;
  refundRequest?: RefundRequest;
}

export interface DeliveryAddress {
  id: string;
  label: string;
  recipient: string;
  line1: string;
  city: string;
  state: string;
  pincode: string;
  phone: string;
  isDefault: boolean;
}

export interface StoreCustomer {
  id: string;
  name: string;
  email: string;
  phone: string;
  segment: 'Retail Reader' | 'Institutional' | 'Bookstore Partner';
  joinedAt: string;
  addresses: DeliveryAddress[];
  notes: string;
}

export type DiscountType = 'percentage' | 'fixed';
export type DiscountEligibility = 'all' | 'collections' | 'books';

export interface DiscountCoupon {
  id: string;
  code: string;
  title: string;
  type: DiscountType;
  value: number; // percent (1-90) or paise for fixed
  minOrderPaise: number;
  startsAt: string;
  endsAt: string;
  usageLimit: number;
  usedCount: number;
  eligibility: DiscountEligibility;
  eligibleIds: string[];
  active: boolean;
}

export interface ShippingMethod {
  id: string;
  name: string;
  carrier: string;
  estimatedDays: string;
  flatRatePaise: number;
  freeThresholdPaise: number;
  codAvailable: boolean;
  active: boolean;
}

export interface ShippingZone {
  id: string;
  name: string;
  regions: string[];
  pincodePrefixes: string[];
  serviceable: boolean;
  methods: ShippingMethod[];
}

export interface DispatchSettings {
  originWarehouseName: string;
  originPincode: string;
  handlingHours: number;
  cutoffTimeIst: string;
  autoAssignAwb: boolean;
  enableCod: boolean;
  maxCodOrderPaise: number;
}

export interface HomepageFlyer {
  id: string;
  title: string;
  kicker: string;
  subtitle: string;
  ctaLabel: string;
  targetSlug: string;
  palette: CoverPalette;
  active: boolean;
  order: number;
}

export interface EditorialSection {
  id: string;
  heading: string;
  summary: string;
  collectionId: string;
  layout: 'grid' | 'spotlight' | 'list';
  visible: boolean;
  order: number;
}

export interface StorefrontBanner {
  id: string;
  message: string;
  ctaText: string;
  targetPath: string;
  tone: 'navy' | 'copper' | 'neutral';
  active: boolean;
}

export interface StorefrontConfig {
  flyers: HomepageFlyer[]; // Strict invariant: max 3 flyers
  featuredBookIds: string[];
  newArrivalBookIds: string[];
  bestsellerBookIds: string[];
  curatedCollectionIds: string[];
  editorialSections: EditorialSection[];
  banners: StorefrontBanner[];
}

export interface PublicationHistoryEntry {
  id: string;
  bookId: string;
  bookTitle: string;
  fromState: PublicationState;
  toState: PublicationState;
  revision: number;
  digest: string;
  actor: string;
  role: BookstoreRole;
  note: string;
  timestamp: string;
}

export interface AuditLogEntry {
  id: string;
  timestamp: string;
  module: BookstoreSectionId;
  action: string;
  entityType: string;
  entityId: string;
  summary: string;
  actor: string;
  role: BookstoreRole;
  severity: 'info' | 'warning' | 'critical';
}

export interface StorePreferences {
  storeName: string;
  legalEntityName: string;
  supportEmail: string;
  supportPhone: string;
  currency: 'INR';
  gstin: string;
  defaultLanguage: string;
  invoicePrefix: string;
  lowStockDefaultThreshold: number;
}

export interface CatalogueConfiguration {
  apiVersion: 'bookstore.v1';
  publicFeedPath: '/api/bookstore/v1/catalogue';
  requireApprovalBeforePublish: boolean;
  enforceMaxThreeFlyers: boolean;
  autoSyncMedusaPricing: boolean;
  allowPreorders: boolean;
  cacheTtlSeconds: number;
}

export interface BookstoreState {
  isSynthetic: boolean;
  datasetVersion: string;
  role: BookstoreRole;
  actorName: string;
  books: StoreBook[];
  authors: CatalogueAuthor[];
  categories: StoreCategory[];
  collections: StoreCollection[];
  locations: StockLocation[];
  inventory: InventoryAllocation[];
  movements: InventoryMovement[];
  orders: StoreOrder[];
  customers: StoreCustomer[];
  discounts: DiscountCoupon[];
  shippingZones: ShippingZone[];
  dispatchSettings: DispatchSettings;
  storefront: StorefrontConfig;
  publicationHistory: PublicationHistoryEntry[];
  auditLogs: AuditLogEntry[];
  preferences: StorePreferences;
  catalogueConfig: CatalogueConfiguration;
  /** Used to simulate a server-side revision conflict in Draft & Publication */
  serverRevisionOverrides: Record<string, number>;
}

export interface PublishingProjectSummary {
  id: string;
  title: string;
  authorName: string;
  stage: string;
}

export interface ActionResult<T = undefined> {
  ok: boolean;
  message: string;
  code?: 'PERMISSION_DENIED' | 'VALIDATION_ERROR' | 'CONFLICT' | 'LIMIT_EXCEEDED' | 'NOT_FOUND';
  data?: T;
}
