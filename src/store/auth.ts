import { AuthSnapshot, emptySnapshot } from '../types';

let state: AuthSnapshot = emptySnapshot();
const listeners: Array<(snapshot: AuthSnapshot) => void> = [];

function clone(snapshot: AuthSnapshot): AuthSnapshot {
  return { ...snapshot };
}

export function getState(): AuthSnapshot {
  return clone(state);
}

export function hasState(): boolean {
  return Boolean(state.token) || state.auth_status !== 'none';
}

export function replaceState(next: AuthSnapshot, notify = true): AuthSnapshot {
  state = clone(next);
  if (notify) emitChange();
  return clone(state);
}

export function patchState(patch: Partial<AuthSnapshot>, notify = true): AuthSnapshot {
  state = { ...state, ...patch };
  if (notify) emitChange();
  return clone(state);
}

export function subscribe(listener: (snapshot: AuthSnapshot) => void): () => void {
  listeners.push(listener);
  return () => {
    const index = listeners.indexOf(listener);
    if (index >= 0) listeners.splice(index, 1);
  };
}

export function emitChange(): void {
  const snapshot = clone(state);
  for (const listener of listeners.slice()) {
    try {
      listener(snapshot);
    } catch (_error) {
      // A faulty subscriber must not break other subscribers.
    }
  }
}

export function resetState(): void {
  state = emptySnapshot();
  listeners.length = 0;
}
