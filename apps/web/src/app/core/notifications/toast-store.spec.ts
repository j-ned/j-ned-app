import { TestBed } from '@angular/core/testing';
import { ToastStore } from './toast-store';
import type { ToastSeverity } from '@shared/ui/toast.types';

describe('ToastStore', () => {
  let store: ToastStore;

  const titles = (): readonly { severity: ToastSeverity; summary: string }[] =>
    store.messages().map((entry) => ({ severity: entry.severity, summary: entry.summary }));

  beforeEach(() => {
    store = TestBed.inject(ToastStore);
  });

  it.each<[ToastSeverity, string]>([
    ['success', 'Succès'],
    ['info', 'Information'],
    ['warn', 'Attention'],
    ['error', 'Erreur'],
  ])(
    'Given a %s toast without a title When it is added Then it is titled « %s »',
    (severity, summary) => {
      store.add({ severity, detail: 'Détail', life: 0 });

      expect(titles()).toEqual([{ severity, summary }]);
    },
  );

  it('Given a toast without severity nor title When it is added Then it is an info titled « Information »', () => {
    store.add({ detail: 'Détail', life: 0 });

    expect(titles()).toEqual([{ severity: 'info', summary: 'Information' }]);
  });

  it('Given a toast with its own title When it is added Then that title is kept', () => {
    store.add({ severity: 'success', summary: 'Message envoyé', detail: 'Détail', life: 0 });

    expect(titles()).toEqual([{ severity: 'success', summary: 'Message envoyé' }]);
  });

  describe('lifetime', () => {
    beforeEach(() => vi.useFakeTimers());
    afterEach(() => vi.useRealTimers());

    it.each<ToastSeverity>(['success', 'info'])(
      'Given a %s toast without a lifetime When 3 seconds pass Then it is gone',
      (severity) => {
        store.add({ severity, detail: 'Détail' });

        vi.advanceTimersByTime(3000);

        expect(store.messages()).toEqual([]);
      },
    );

    it.each<ToastSeverity>(['error', 'warn'])(
      'Given a %s toast without a lifetime When a minute passes Then it stays until closed',
      (severity) => {
        store.add({ severity, detail: 'techChoices.4.why: Trop grand' });

        vi.advanceTimersByTime(60_000);
        expect(titles()).toHaveLength(1);

        store.dismiss(store.messages()[0]?.id ?? -1);
        expect(store.messages()).toEqual([]);
      },
    );

    it('Given an error toast with its own lifetime When that lifetime passes Then it is gone', () => {
      store.add({ severity: 'error', detail: 'Détail', life: 5000 });

      vi.advanceTimersByTime(5000);

      expect(store.messages()).toEqual([]);
    });
  });
});
