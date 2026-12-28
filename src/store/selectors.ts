/**
 * Sélecteurs ciblés sur `useCoachOsStore`. Les composants UI doivent
 * importer ces sélecteurs plutôt que de lire l'état complet, pour limiter
 * les re-renders.
 */

import { useMemo } from 'react';
import { useCoachOsStore, type CoachOsState } from './index';









export const selectCycles = (s: CoachOsState) => s.history.cycles;

// === Slice "catalog" ===
export const selectCatalog = (s: CoachOsState) => s.catalog;


export const useCatalog = () => useCoachOsStore(selectCatalog);

/**
 * « Aujourd'hui » du point de vue de l'app — la date à passer à TOUT calcul qui
 * dépend du temps (fenêtres glissantes, couverture de la semaine en cours,
 * fraîcheur des Plafonds).
 * Fixe tant que l'écran reste monté. Dans un écran, ne pas appeler `new Date()`
 * directement : deux calculs du même écran pourraient tomber sur deux jours.
 */
export function useToday(): Date {
  return useMemo(() => new Date(), []);
}

/**
 * Marque de salle déclarée par l'user. Utilisé par
 * `displayExerciseName` pour afficher le nom commercial des machines
 * (ex. « Matrix Aura Pulldown » au lieu de « Tirage vertical poulie
 * haute »). `null` si profil non chargé ou pas de salle déclarée.
 */
export const selectGymBrand = (s: CoachOsState) =>
  s.userState?.profile?.gym_brand ?? null;
export const useGymBrand = () => useCoachOsStore(selectGymBrand);
