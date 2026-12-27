type AuthorItem = {id:string;name:string};

/**
 * Converts an author's name into a clean, lowercase, ASCII SEO-friendly URL slug.
 * Example: "Dr. Priyanka Gaur" -> "dr-priyanka-gaur"
 */
export function slugifyAuthorName(value: string): string {
  return (value || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

/**
 * Normalizes an author's stable ID into a compact URL-safe token used for
 * deterministic disambiguation (or fallback when a name has no Latin characters).
 */
export function normalizeAuthorIdToken(id: string): string {
  return (id || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export interface AuthorSlugIndex {
  slugById: Map<string, string>;
  authorBySlug: Map<string, AuthorItem>;
}

/**
 * Builds a deterministic, collision-free mapping between publicly visible authors
 * and their unique `/authors/:slug` URLs.
 *
 * - Unique names produce clean `/authors/author-name` slugs.
 * - Duplicate names are disambiguated using each author's stable ID so URLs
 *   never shift when authors are reordered in the Admin Panel.
 * - Names with no Latin characters fall back to a clean ID-based slug.
 */
export function buildAuthorSlugIndex(authors: AuthorItem[]): AuthorSlugIndex {
  const baseSlugCounts = new Map<string, number>();

  for (const author of authors) {
    const base = slugifyAuthorName(author.name);
    if (base) {
      baseSlugCounts.set(base, (baseSlugCounts.get(base) || 0) + 1);
    }
  }

  const slugById = new Map<string, string>();
  const authorBySlug = new Map<string, AuthorItem>();

  for (const author of authors) {
    const base = slugifyAuthorName(author.name);
    const idToken = normalizeAuthorIdToken(author.id) || 'profile';

    let candidate: string;
    if (!base) {
      candidate = idToken;
    } else if ((baseSlugCounts.get(base) || 0) > 1) {
      candidate = `${base}-${idToken}`;
    } else {
      candidate = base;
    }

    // Final safeguard in the rare case an explicit ID equals another author's slug
    let finalSlug = candidate;
    let suffix = 2;
    while (authorBySlug.has(finalSlug)) {
      finalSlug = `${candidate}-${suffix}`;
      suffix += 1;
    }

    slugById.set(author.id, finalSlug);
    authorBySlug.set(finalSlug, author);
  }

  return { slugById, authorBySlug };
}

/**
 * Returns the canonical URL slug for a specific author within the public roster.
 */
export function getAuthorSlug(author: AuthorItem, allAuthors?: AuthorItem[]): string {
  if (allAuthors && allAuthors.length > 0) {
    const { slugById } = buildAuthorSlugIndex(allAuthors);
    const indexed = slugById.get(author.id);
    if (indexed) return indexed;
  }
  return slugifyAuthorName(author.name) || normalizeAuthorIdToken(author.id) || 'author';
}

/**
 * Returns the full shareable path for an author profile, e.g. `/authors/dr-priyanka-gaur`.
 */
export function getAuthorProfilePath(author: AuthorItem, allAuthors?: AuthorItem[]): string {
  return `/authors/${getAuthorSlug(author, allAuthors)}`;
}

/**
 * Resolves a URL slug back to a publicly visible AuthorItem.
 * Supports canonical slugs as well as direct normalized author IDs for resilience.
 */
export function resolveAuthorBySlug<T extends AuthorItem>(
  authors: T[],
  rawSlug: string
): { author: T; canonicalSlug: string } | null {
  if (!rawSlug || authors.length === 0) return null;

  let decoded = rawSlug;
  try {
    decoded = decodeURIComponent(rawSlug);
  } catch {
    decoded = rawSlug;
  }
  const normalized = decoded.trim().toLowerCase().replace(/^\/+|\/+$/g, '');
  if (!normalized) return null;

  const { slugById, authorBySlug } = buildAuthorSlugIndex(authors);

  const exactMatch = authorBySlug.get(normalized);
  if (exactMatch) {
    return {
      author: exactMatch as T,
      canonicalSlug: slugById.get(exactMatch.id) || normalized,
    };
  }

  // Fallback: match by stable normalized author ID (e.g. /authors/auth-101)
  const idMatch = authors.find(
    (a) =>
      a.id.trim().toLowerCase() === normalized ||
      normalizeAuthorIdToken(a.id) === normalized
  );
  if (idMatch) {
    return {
      author: idMatch,
      canonicalSlug: slugById.get(idMatch.id) || normalized,
    };
  }

  return null;
}
