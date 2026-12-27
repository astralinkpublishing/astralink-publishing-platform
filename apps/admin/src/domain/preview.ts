/// <reference types="vite/client" />

export const isolatedPreview = import.meta.env.MODE === 'ppms-preview';

/** Synthetic preview mode is strictly restricted to explicit ppms-preview mode. */
export const syntheticPreviewAllowed = isolatedPreview;

/** Synthetic Phase 1 component gallery is strictly excluded from live production builds. */
export const designSystemGalleryEnabled = syntheticPreviewAllowed;

export function liveLink(url: string): string | undefined {
  return isolatedPreview ? undefined : url;
}
