import rawData from "../data/userGuideData.json";
import {
  UserGuideDataset,
  UserGuideNavNode,
  UserGuideNeighbor,
  UserGuidePage,
} from "./userGuideTypes";

export const DEFAULT_USER_GUIDE_SLUG = "introduction";

const dataset = rawData as unknown as UserGuideDataset;

const pagesBySlug = new Map<string, UserGuidePage>(
  dataset.pages.map((p) => [p.slug, p]),
);

const pageIndexBySlug = new Map<string, number>(
  dataset.pages.map((p, idx) => [p.slug, idx]),
);

export function getUserGuideNavTree(): UserGuideNavNode[] {
  return dataset.navTree;
}

export function getUserGuideTotalPages(): number {
  return dataset.totalPages;
}

export function getUserGuidePage(slug: string): UserGuidePage | null {
  return pagesBySlug.get(slug) ?? null;
}

export function getUserGuideNeighbors(slug: string): {
  prev: UserGuideNeighbor | null;
  next: UserGuideNeighbor | null;
} {
  const idx = pageIndexBySlug.get(slug);
  if (idx === undefined) {
    return { prev: null, next: null };
  }
  const prevPage = idx > 0 ? dataset.pages[idx - 1] : undefined;
  const nextPage =
    idx < dataset.pages.length - 1 ? dataset.pages[idx + 1] : undefined;

  return {
    prev: prevPage ? { slug: prevPage.slug, title: prevPage.title } : null,
    next: nextPage ? { slug: nextPage.slug, title: nextPage.title } : null,
  };
}
