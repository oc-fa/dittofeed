import rawData from "../data/apiReferenceData.json";
import {
  ApiReferenceDataset,
  ApiReferenceEndpoint,
  ApiReferenceNavItem,
} from "./apiReferenceTypes";

export const DEFAULT_API_REFERENCE_SLUG = "endpoints/apps/identify";

const dataset = rawData as unknown as ApiReferenceDataset;

const endpointsBySlug = new Map<string, ApiReferenceEndpoint>(
  dataset.endpoints.map((ep) => [ep.slug, ep]),
);

const navItems: ApiReferenceNavItem[] = dataset.endpoints.map((ep) => ({
  slug: ep.slug,
  title: ep.title,
  method: ep.method,
  path: ep.path,
  category: ep.category,
}));

export function getApiReferenceNavItems(): ApiReferenceNavItem[] {
  return navItems;
}

export function getApiReferenceEndpoint(
  slug: string,
): ApiReferenceEndpoint | null {
  return endpointsBySlug.get(slug) ?? null;
}
