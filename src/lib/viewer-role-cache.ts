import { isUserRole, type UserRole } from "./auth";

const STORAGE_KEY = "tka-viewer-role";
let memoryRole: UserRole | null = null;

/**
 * Hydration-safe synchronous read:
 * - On SSR and initial document hydration, memoryRole is null on both sides (zero React #418 mismatch).
 * - On in-app SPA navigation (e.g. tapping 浏览 from /nurse), memoryRole is already populated in JS memory (0ms instant render).
 */
export function readCachedViewerRole(): UserRole | null {
  return memoryRole;
}

/**
 * Post-hydration sessionStorage fallback for cold opens before /api/auth/role completes.
 * Call only inside useEffect, never during render/useState initializer.
 */
export function readPersistedViewerRole(): UserRole | null {
  if (memoryRole) return memoryRole;
  if (typeof window === "undefined") return null;
  try {
    const stored = window.sessionStorage.getItem(STORAGE_KEY);
    if (isUserRole(stored)) {
      memoryRole = stored;
      return stored;
    }
  } catch {
    // Ignore storage access errors in restricted WebViews.
  }
  return null;
}

export function writeCachedViewerRole(role: UserRole | null) {
  memoryRole = role;
  if (typeof window === "undefined") return;
  try {
    if (role) {
      window.sessionStorage.setItem(STORAGE_KEY, role);
    } else {
      window.sessionStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // Ignore storage access errors in restricted WebViews.
  }
}

export function clearCachedViewerRole() {
  writeCachedViewerRole(null);
}
