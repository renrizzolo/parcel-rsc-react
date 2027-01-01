"use client";

import { type RSCRequestInit, fetchRSC } from "@parcel/rsc/client";
import { type ReactNode } from "react";
import { updateRoot } from "./client-entry.js";
import { RouteData } from "./types.js";
import { getPathData } from "./util.js";

let latestNavigationId = 0;

/**
 * Invalidate any in-flight RSC navigation so stale responses don't commit
 * after a newer navigation (such as an in-page hash change).
 */
export function cancelNavigation() {
  latestNavigationId += 1;
}

// fetch and render an rsc route, invoking onCommit once the new root has committed
export async function navigate(
  pathname: string,
  routes: RouteData[],
  /** callback invoked after the new RSC root commits to the DOM */
  onCommit: (url: string) => void
) {
  const navigationId = ++latestNavigationId;

  const path = getPathData(pathname, routes);

  if (!path) {
    console.warn(`No route found for ${pathname}`);

    if (routes.some((r) => r.path === "/404")) {
      // we have a 404 page, navigate there
      void navigate("/404", routes, () => {
        // show the original not found path (rather than 404) in the URL
        onCommit(pathname);
      });
    }

    return;
  }

  try {
    const root = await fetchRSCWithPreloadCache<ReactNode>(path.rsc);

    if (navigationId !== latestNavigationId) {
      return;
    }

    updateRoot(root, () => {
      if (navigationId !== latestNavigationId) {
        return;
      }

      onCommit(path.url);
    });

    // after a successful navigation, we can clear the cache
    // note everything is static currently, we don't need to clear the cache
    // fetchCache.clear();
  } catch (e) {
    console.error(`Error fetching ${path.path} RSC`, e);
  }
}

export const MAX_CACHE_SIZE = 50;

async function fetchRSCWithPreloadCache<T>(
  url: string | URL | Request,
  options?: RSCRequestInit
): Promise<T> {
  const existing = fetchCache.get(url);
  if (existing) {
    // Refresh insertion order so Map acts as an LRU cache
    fetchCache.delete(url);
    fetchCache.set(url, existing);
    return existing as Promise<T>;
  }

  const promise = fetchRSC<T>(url, options).catch((error) => {
    fetchCache.delete(url);

    throw error;
  });

  fetchCache.set(url, promise);

  // keep the cache bounded, removing the least-recently-used entries
  while (fetchCache.size > MAX_CACHE_SIZE) {
    const firstKey = fetchCache.keys().next().value;

    if (!firstKey) {
      break;
    }

    fetchCache.delete(firstKey);
  }

  return promise;
}

export const fetchCache = new Map<string | URL | Request, Promise<unknown>>();

export function clearFetchCache() {
  fetchCache.clear();
}

export async function prefetch(
  pathname: string,
  routes: RouteData[],
  signal?: AbortSignal
) {
  const path = getPathData(pathname, routes);

  if (!path) {
    return;
  }

  try {
    await fetchRSCWithPreloadCache<ReactNode>(path.rsc, { signal });
  } catch (error) {
    // don't throw or log if the signal is aborted - this is expected
    if (
      signal?.aborted ||
      (error instanceof Error && error.name === "AbortError")
    ) {
      return;
    }

    if (error instanceof Error) {
      console.error(`Error prefetching ${pathname} RSC`, error);
      return;
    }
  }
}
