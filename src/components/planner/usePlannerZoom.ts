'use client';

import { useSyncExternalStore } from 'react';
import { DEFAULT_PLANNER_ZOOM, PLANNER_ZOOM_STORAGE_KEY, parsePlannerZoom, type PlannerZoom } from '@/lib/planner/zoom';

const listeners = new Set<() => void>();
let fallbackZoom: PlannerZoom | null = null;

function subscribe(listener: () => void) {
  listeners.add(listener);
  const onStorage = (event: StorageEvent) => { if (event.key === PLANNER_ZOOM_STORAGE_KEY) listener(); };
  window.addEventListener('storage', onStorage);
  return () => { listeners.delete(listener); window.removeEventListener('storage', onStorage); };
}

function readZoom(): PlannerZoom {
  try {
    return parsePlannerZoom(window.localStorage.getItem(PLANNER_ZOOM_STORAGE_KEY));
  } catch {
    return DEFAULT_PLANNER_ZOOM;
  }
}

function writeZoom(zoom: PlannerZoom) {
  try {
    window.localStorage.setItem(PLANNER_ZOOM_STORAGE_KEY, zoom);
    fallbackZoom = null;
  } catch {
    // Storage can be unavailable (private mode, quota); the choice then lasts only until reload.
    fallbackZoom = zoom;
  }
  listeners.forEach((listener) => listener());
}

/**
 * Time-grid zoom remembered on this device. The server render and hydration use Normal,
 * then the stored level is applied on the client, so markup always matches.
 */
export function usePlannerZoom() {
  const zoom = useSyncExternalStore(subscribe, () => fallbackZoom ?? readZoom(), () => DEFAULT_PLANNER_ZOOM);
  return [zoom, writeZoom] as const;
}
