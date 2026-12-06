/**
 * Champ « Notes sur l'exercice » des fiches (catalogue et
 * bouton « i » de la séance). Une seule note par exercice, enregistrée quand le
 * champ perd le focus ou quand la fiche se ferme. Désactivé en démo.
 *
 * Le champ a la hauteur de son texte : une ligne vide ou d'une ligne, et il ne
 * grandit que quand le texte passe vraiment à la ligne.
 *
 * Pendant la saisie, une croix au bout du champ vide la note ; le champ garde
 * le focus, et la note vide s'enregistre quand il le perd, comme une frappe.
 */

import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useEngine } from '@/hooks/useEngine';
import { useCoachOsStore } from '@/store';
import { useDemoMode } from '@/store/selectors';

export function ExerciseNoteField({ exerciseId }: { readonly exerciseId: string }) {
  const engine = useEngine();
  const demoActive = useDemoMode();
  const saved = useCoachOsStore((s) => s.userState?.exercise_notes[exerciseId] ?? '');
  const [draft, setDraft] = useState(saved);
  const id = useId();
  const champ = useRef<HTMLTextAreaElement>(null);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    setDraft(saved);
  }, [saved, exerciseId]);

  // Hauteur ajustée au texte (bordures comprises), à chaque frappe.
  useLayoutEffect(() => {
    const el = champ.current;
    if (el === null) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight + el.offsetHeight - el.clientHeight}px`;
  }, [draft]);

  // Fiche fermée pendant la saisie : le blur ne part pas toujours, on enregistre
  // au démontage si le texte a changé.
  useEffect(
    () => () => {
      if (demoActive) return;
      const current = useCoachOsStore.getState().userState?.exercise_notes[exerciseId] ?? '';
      if (draftRef.current.trim() !== current) {
        void engine.setExerciseNote(exerciseId, draftRef.current);
      }
    },
    [engine, exerciseId, demoActive],
  );

  function commit() {
    if (demoActive || draft.trim() === saved) return;
    void engine.setExerciseNote(exerciseId, draft);
  }

  function effacer() {
    setDraft('');
    champ.current?.focus();
  }

  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={id} className="text-[10px] uppercase tracking-wide text-anthracite-300">
        Notes sur l'exercice
      </label>
      {/* `group` : la croix n'apparaît que pendant la saisie (focus dans le bloc). */}
      <div className="group relative">
        <textarea
          id={id}
          data-testid={`exercise-note-${exerciseId}`}
          value={draft}
          disabled={demoActive}
          ref={champ}
          rows={1}
          maxLength={500}
          placeholder="Réglages de la machine, placement, consignes…"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          className="w-full resize-none rounded-lg border border-anthracite-700 bg-anthracite-900 py-1.5 pl-3 pr-9 text-sm leading-relaxed text-white outline-none placeholder:text-anthracite-500 focus:border-sang-700/60 disabled:opacity-60"
        />
        {draft !== '' && !demoActive && (
          <button
            type="button"
            aria-label="Effacer la note"
            data-testid={`exercise-note-clear-${exerciseId}`}
            // Empêche le champ de perdre le focus au toucher : sans cela, la
            // croix disparaîtrait avant que le clic ne l'atteigne.
            onMouseDown={(e) => e.preventDefault()}
            onClick={effacer}
            className="absolute right-0 top-0 hidden h-9 w-9 items-center justify-center text-lg leading-none text-anthracite-400 transition hover:text-white group-focus-within:flex"
          >
            ×
          </button>
        )}
      </div>
    </div>
  );
}
