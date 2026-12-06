/**
 * Nom affiché d'une séance.
 *
 * Convention : le mot « Séance » appartient à l'**UI**
 * (étiquette de section, en-tête, mot de liaison dans une phrase), PAS au nom.
 * Le nom affiché est donc « A — Full », « B — Lower », « Push »… — jamais
 * « Séance A — Full ».
 *
 * Transformation **à l'affichage uniquement** : les labels stockés (cycle_plan,
 * feedbacks, démo Alex) gardent leur format moteur (« Full A », « Push »,
 * « Workout A2 »…). Avantages : s'applique immédiatement aux plans existants,
 * aucune migration de données.
 *
 * Règles :
 *  - « Full A » (préfixe + lettre A-F finale) → « A — Full ».
 *    Depuis Conv #28, `renumberSessionLabels` lettre TOUTES les séances custom
 *    avec une lettre globale unique (« Upper A / Lower B / Focus E ») ; ce cas
 *    couvre donc tous les plans custom.
 *  - tout le reste (« Push », « A2 », labels d'auteur guidés) → tel quel.
 */

const TRAILING_LETTER = /^(.+\S) ([A-F])$/;

export function formatSessionLabel(label: string): string {
  const trimmed = label.trim();
  const m = TRAILING_LETTER.exec(trimmed);
  if (m !== null) {
    return `${m[2]} — ${m[1]}`;
  }
  return trimmed;
}

/**
 * Nom affiché d'une séance / d'un jour de cycle.
 *
 * Le `custom_name` choisi par l'utilisateur prime sur le label moteur. Sinon on
 * retombe sur la transformation d'affichage habituelle. L'identité de rotation
 * (A/B/C) reste portée par `label` : on ne l'altère jamais ici. Une séance du
 * mode Kotsh n'a pas de nom : chaîne vide (voir `sessionNameOrDate`).
 */
export function sessionDisplayName(s: {
  readonly custom_name?: string | null;
  readonly label: string;
}): string {
  const c = s.custom_name?.trim();
  return c !== undefined && c.length > 0 ? c : formatSessionLabel(s.label);
}

/** Nom d'une séance, ou sa date quand elle n'en a pas (mode Kotsh). */
export function sessionNameOrDate(s: {
  readonly custom_name?: string | null;
  readonly label: string;
  readonly seance_date: string;
}): string {
  const name = sessionDisplayName(s);
  return name.length > 0 ? name : formatLongDate(s.seance_date);
}

const DAYS = ['dimanche', 'lundi', 'mardi', 'mercredi', 'jeudi', 'vendredi', 'samedi'];
const MONTHS = [
  'janvier',
  'février',
  'mars',
  'avril',
  'mai',
  'juin',
  'juillet',
  'août',
  'septembre',
  'octobre',
  'novembre',
  'décembre',
];

/** « Vendredi 5 décembre », « Lundi 1er juin » (`YYYY-MM-DD`, date locale). */
export function formatLongDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
  const day = DAYS[date.getDay()]!;
  return `${day[0]!.toUpperCase()}${day.slice(1)} ${d === 1 ? '1er' : d} ${MONTHS[(m ?? 1) - 1]}`;
}

/** « Samedi 06/12 » (`YYYY-MM-DD`, date locale) : l'en-tête d'une séance. */
export function formatShortDate(key: string): string {
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y!, (m ?? 1) - 1, d ?? 1);
  const day = DAYS[date.getDay()]!;
  const two = (n: number | undefined): string => String(n ?? 1).padStart(2, '0');
  return `${day[0]!.toUpperCase()}${day.slice(1)} ${two(d)}/${two(m)}`;
}

/**
 * Nom affiché d'une séance repérée par son label de rotation
 * (« C »), lu sur le **jour du programme** qui porte ce label : un renommage du
 * jour s'applique donc aussi aux séances déjà faites. Hors programme (séance
 * libre, ancien cycle), on retombe sur le label.
 */
export function dayDisplayName(
  label: string,
  plan: { readonly days: ReadonlyArray<{ readonly label: string; readonly custom_name?: string | null }> } | null,
): string {
  const day = plan?.days.find((d) => d.label === label);
  return day !== undefined ? sessionDisplayName(day) : formatSessionLabel(label);
}
