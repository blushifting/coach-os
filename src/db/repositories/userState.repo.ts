import type { UserState } from '@/engine/models';
import { getDb } from '../schema';
import { deserializeUserState } from '../serialize';

const SINGLETON_ID = 1 as const;

/** Lit l'état utilisateur (null si vide). */
export async function loadUserState(): Promise<UserState | null> {
  const row = await getDb().userState.get(SINGLETON_ID);
  if (row === undefined) return null;
  return deserializeUserState(row.state);
}
