import { useEffect } from 'react';

/**
 * Garde l'écran allumé tant que `active` est vrai et que l'app est affichée.
 *
 * Le navigateur relâche le verrou dès que l'app passe en arrière-plan : on le
 * redemande au retour. Sans effet là où le téléphone ne le permet pas (API
 * absente, économie d'énergie), et jamais d'erreur à l'écran pour autant.
 */
export function useWakeLock(active: boolean): void {
  useEffect(() => {
    if (!active || !('wakeLock' in navigator)) return;
    let stopped = false;
    let lock: WakeLockSentinel | null = null;

    const request = async () => {
      if (document.visibilityState !== 'visible') return;
      if (lock !== null && !lock.released) return;
      try {
        const next = await navigator.wakeLock.request('screen');
        // La séance a pu être quittée pendant la demande, ou deux demandes se croiser.
        if (stopped || (lock !== null && !lock.released)) void next.release();
        else lock = next;
      } catch {
        /* refusé : l'écran s'éteint comme d'habitude */
      }
    };
    const onVisible = () => void request();

    void request();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      stopped = true;
      document.removeEventListener('visibilitychange', onVisible);
      void lock?.release();
    };
  }, [active]);
}
