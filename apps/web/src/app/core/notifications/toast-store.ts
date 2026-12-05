import { DestroyRef, inject, Injectable, signal } from '@angular/core';
import type { ToastEntry, ToastMessage, ToastSeverity } from '@shared/ui/toast.types';
import { injectIsBrowser } from '@core/ssr/inject-is-browser';

// Une erreur ou un avertissement reste jusqu'à sa fermeture : la cause d'un refus (champ trop long…)
// doit pouvoir être lue, ce que 3 secondes ne permettent pas toujours. `0` : pas de fermeture auto.
const DEFAULT_LIFE_MS: Record<ToastSeverity, number> = {
  success: 3000,
  info: 3000,
  warn: 0,
  error: 0,
};

const DEFAULT_SUMMARY: Record<ToastSeverity, string> = {
  success: 'Succès',
  info: 'Information',
  warn: 'Attention',
  error: 'Erreur',
};

@Injectable({ providedIn: 'root' })
export class ToastStore {
  private readonly _isBrowser = injectIsBrowser();
  private readonly _timers = new Map<number, ReturnType<typeof setTimeout>>();
  private _nextId = 1;

  readonly messages = signal<readonly ToastEntry[]>([]);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.clear());
  }

  add(message: ToastMessage): void {
    const severity: ToastSeverity = message.severity ?? 'info';
    const entry: ToastEntry = {
      id: this._nextId++,
      severity,
      summary: message.summary ?? DEFAULT_SUMMARY[severity],
      ...(message.detail !== undefined && { detail: message.detail }),
      life: message.life ?? DEFAULT_LIFE_MS[severity],
    };

    this.messages.update((current) => [...current, entry]);

    if (entry.life > 0 && this._isBrowser) {
      const handle = setTimeout(() => this.dismiss(entry.id), entry.life);
      this._timers.set(entry.id, handle);
    }
  }

  dismiss(id: number): void {
    this.clearTimer(id);
    this.messages.update((current) => current.filter((m) => m.id !== id));
  }

  clear(): void {
    for (const id of this._timers.keys()) this.clearTimer(id);
    this.messages.set([]);
  }

  private clearTimer(id: number): void {
    const handle = this._timers.get(id);
    if (handle !== undefined) {
      clearTimeout(handle);
      this._timers.delete(id);
    }
  }
}
