import type { AppRuntimeMode } from './appMode.ts';

export interface SessionSnapshot {
  generation: number;
  uid: string | null;
  mode: AppRuntimeMode;
  sessionKey: string;
}

export interface SessionRequestToken {
  readonly generation: number;
  readonly uid: string | null;
  readonly mode: AppRuntimeMode;
  readonly sessionKey: string;
  isCurrent: () => boolean;
}

export function buildSessionKey(
  mode: AppRuntimeMode,
  uid: string | null,
  generation: number,
): string {
  const scope = mode === 'connected' ? `uid:${uid ?? 'none'}` : mode;
  return `${scope}:g${generation}`;
}

/**
 * UID-scoped monotonic session & async-request guard.
 * Guarantees that slow/in-flight Firestore reads or role checks from a prior user,
 * expired session, logout, or preview/connected transition can never overwrite
 * the active session's state.
 */
export class SessionTransitionController {
  private generation = 0;
  private uid: string | null = null;
  private mode: AppRuntimeMode = 'disconnected';

  getSnapshot(): SessionSnapshot {
    return {
      generation: this.generation,
      uid: this.uid,
      mode: this.mode,
      sessionKey: buildSessionKey(this.mode, this.uid, this.generation),
    };
  }

  /**
   * Advances the session generation immediately when identity, mode, or revocation changes.
   * Returns true if a state-clearing transition occurred.
   */
  transition(nextMode: AppRuntimeMode, nextUid: string | null, forceBump = false): {
    changed: boolean;
    snapshot: SessionSnapshot;
  } {
    const normalizedUid = nextMode === 'connected' ? nextUid : null;
    const changed = forceBump || this.mode !== nextMode || this.uid !== normalizedUid;
    if (changed) {
      this.generation += 1;
      this.mode = nextMode;
      this.uid = normalizedUid;
    }
    return { changed, snapshot: this.getSnapshot() };
  }

  /**
   * Immediately invalidates all active tokens (used on sign-out, expiry, or revocation).
   */
  invalidate(): SessionSnapshot {
    this.generation += 1;
    this.mode = 'disconnected';
    this.uid = null;
    return this.getSnapshot();
  }

  /**
   * Issues a request guard token bound to the current generation, UID, and runtime mode.
   */
  beginRequest(): SessionRequestToken {
    const capturedGen = this.generation;
    const capturedUid = this.uid;
    const capturedMode = this.mode;
    const sessionKey = buildSessionKey(capturedMode, capturedUid, capturedGen);
    return {
      generation: capturedGen,
      uid: capturedUid,
      mode: capturedMode,
      sessionKey,
      isCurrent: () =>
        this.generation === capturedGen &&
        this.uid === capturedUid &&
        this.mode === capturedMode,
    };
  }

  isStale(token: SessionRequestToken): boolean {
    return !token.isCurrent();
  }
}
