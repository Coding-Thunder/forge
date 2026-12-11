/**
 * Pagination contract (isomorphic).
 *
 * Lists use offset pagination: `?page=2&pageSize=20` (page is 1-based,
 * pageSize defaults to 20, max 50). Messages use cursors.
 */

export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 50;

export interface PageParams {
  page: number;
  pageSize: number;
}

export interface Paginated<T> {
  items: T[];
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface CursorPage<T> {
  items: T[];
  nextCursor: string | null;
}

type SearchParamsLike = URLSearchParams | Record<string, string | string[] | undefined>;

function readParam(source: SearchParamsLike, key: string): string | undefined {
  if (source instanceof URLSearchParams) return source.get(key) ?? undefined;
  const value = source[key];
  return Array.isArray(value) ? value[0] : value;
}

function toPositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export function parsePageParams(
  source: SearchParamsLike,
  defaults: { pageSize?: number } = {},
): PageParams {
  const fallbackSize = Math.min(defaults.pageSize ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const page = Math.min(toPositiveInt(readParam(source, "page"), 1), 10_000);
  const pageSize = Math.min(toPositiveInt(readParam(source, "pageSize"), fallbackSize), MAX_PAGE_SIZE);
  return { page, pageSize };
}

export function pageSkip(params: PageParams): number {
  return (params.page - 1) * params.pageSize;
}

export function paginated<T>(items: T[], total: number, params: PageParams): Paginated<T> {
  return {
    items,
    page: params.page,
    pageSize: params.pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / params.pageSize)),
  };
}
