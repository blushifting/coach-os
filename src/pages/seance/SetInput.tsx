import {
  useEffect,
  useRef,
  useState,
  type FocusEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { cn } from '@/lib/cn';
import { ChargeType } from '@/engine/models';
import { triggerHaptic } from '@/lib/haptics';
import type { SetEntry } from '@/lib/session-runner';

interface SetInputProps {
  readonly index: number;
  readonly entry: SetEntry;
  readonly onChange: (patch: Partial<SetEntry>) => void;
  /**
   * Détermine le rendu du champ charge :
   *  - `BODYWEIGHT` → badge "Poids du corps" non éditable, load_kg verrouillé à 0
   *  - `BODYWEIGHT_LOADED` / `BODYWEIGHT_ASSISTED` → input + chip "PdC" qui force
   *    la charge à 0 (utile pour les jours où on ne se leste pas).
   *  - autres → input kg standard.
   */
  readonly chargeType?: ChargeType;
  /**
   * Mode "Poids du corps seulement" sticky pour cet exo. Active
   * le rendu "PdC figé" (badge non éditable, load_kg verrouillé à 0) même
   * sur les exos BW_LOADED / BW_ASSISTED. La prescription arrive en outre
   * avec load_kg=0 et reps adaptées (cf. `sessionTargets`).
   */
  readonly pdcOnly?: boolean;
  /**
   * Exo unilatéral (`Exercise.uni`). On affiche alors « reps/côté »
   * sur le label des reps pour rappeler que la prescription est par côté (on
   * répète la série de chaque côté). N'affecte pas le calcul de volume.
   */
  readonly unilateral?: boolean;
  /**
   * La charge (ou les reps) de cette série vient d'être changée par l'app, pas
   * par l'utilisateur. Déclenche un flash orange sur la case : sans lui, la valeur
   * changeait en silence sous les yeux de l'utilisateur, qui n'avait aucune raison
   * de relire une série non entamée.
   */
  readonly loadRecalibrated?: boolean;
  readonly repsRecalibrated?: boolean;
  /** Fourchette à viser (« 8–13 »), en filigrane tant que la case des reps est vide. */
  readonly repsRange?: string;
  /** La série à faire maintenant : « ? » dans la case des kilos tant qu'elle est vide. */
  readonly current?: boolean;
  /** Premier jour de l'exercice : on ne coche pas sans avoir touché au curseur. */
  readonly firstDay?: boolean;
  /** La case des kilos attend un choix : contour bleu. */
  readonly askLoad?: boolean;
  /** Les cases à remplir battent deux fois en bleu, avec le bandeau. */
  readonly calling?: boolean;
}

/** Double battement bleu : « c'est ici que ça se passe ». */
const CALL = 'motion-safe:animate-call-blue';

/** Flash d'une case changée par l'app, porté par ses trois éléments (opaques). */
const FIELD_FLASH = 'motion-safe:animate-recalibrate-field';

const RPE_MIN = 6;
const RPE_MAX = 10;
const RPE_STEP = 0.5;
const DRAG_MIN_PX = 4;

/** Bornes de saisie : au-delà, le chiffre de trop est ignoré (pas ramené au maximum). */
const REPS_MAX = 99;
const LOAD_MAX_KG = 999;

/**
 * Toucher une case sélectionne son contenu : le chiffre tapé remplace l'ancien au
 * lieu de s'y ajouter. L'appel différé couvre les navigateurs mobiles, qui
 * reposent le curseur après le focus ; il s'abstient si un chiffre est déjà tapé.
 */
function selectOnFocus(e: FocusEvent<HTMLInputElement>): void {
  const input = e.currentTarget;
  const before = input.value;
  input.select();
  requestAnimationFrame(() => {
    if (document.activeElement === input && input.value === before) input.select();
  });
}

/**
 * Repères de l'échelle Réserve, positionnés en `%` dans le
 * MÊME repère que le thumb (0 % = RPE 6 = « 4+ » … 100 % = RPE 10 = « 0 »)
 * pour que chaque cran tombe pile sous son libellé.
 */
const RESERVE_TICKS = [
  { pct: 0, label: '4+' },
  { pct: 25, label: '3' },
  { pct: 50, label: '2' },
  { pct: 75, label: '1' },
  { pct: 100, label: '0' },
] as const;

/**
 * L'UI affiche les reps encore possibles (la Réserve), pas un effort. Le
 * moteur garde le RPE en interne ; conversion : réserve = 10 − RPE.
 *  - RPE 6  → 4 en réserve → « 4+ » (plancher de l'échelle, on ne descend pas
 *    plus bas : tout ce qui est ≥ 4 en réserve = trop facile pour mesurer)
 *  - RPE 10 → 0 en réserve → « 0 »
 *  - demi-crans : 2,5 en réserve… (virgule décimale FR)
 */
function reserveLabel(rpe: number): string {
  const rir = 10 - rpe;
  if (rir >= 4) return '4+';
  return Number.isInteger(rir) ? String(rir) : String(rir).replace('.', ',');
}

function isBodyweightOnly(charge: ChargeType | undefined): boolean {
  return charge === ChargeType.BODYWEIGHT;
}

/**
 * Refonte layout :
 *  - rangée haute : [Série N] [reps ±] [kg ±] [✓]
 *  - rangée basse : slider RPE avec dégradé sang à gauche du curseur
 *    (vif à RPE 10), valeur courante affichée + cible RPE.
 *
 * Le slider remplace le stepper RPE (case ±) précédent : 1 geste pour
 * tout (range 6→10 par 0.5), avec ressenti visuel direct de l'intensité.
 * Aligné sur la recherche : Borg/Helms RIR encodé comme grade continu
 * 6-10, le slider est plus naturel qu'un input numérique pour ce type
 * d'échelle subjective.
 */
export function SetInput({
  index,
  entry,
  onChange,
  chargeType,
  pdcOnly = false,
  unilateral = false,
  loadRecalibrated = false,
  repsRecalibrated = false,
  repsRange,
  current = false,
  firstDay = false,
  askLoad = false,
  calling = false,
}: SetInputProps) {
  // PdcOnly traite l'exo comme un BW pur (badge figé, charge=0).
  const bodyweightOnly = isBodyweightOnly(chargeType) || pdcOnly;
  const effectiveLoad: number | null = bodyweightOnly ? 0 : entry.load_kg;

  // Le ✓ se grise si une valeur est vide (reps ou charge). Le premier jour d'un
  // exercice, la Réserve sert au calcul : cocher sans l'avoir donnée fait battre le
  // curseur au lieu de valider. Les autres jours, on peut l'ignorer.
  const canCheck =
    entry.reps !== null &&
    entry.reps > 0 &&
    (bodyweightOnly || entry.load_kg !== null);

  const locked = entry.done;
  const disableInputs = locked;
  const disableCheck = !entry.done && !canCheck;

  const checkTitle =
    entry.done || canCheck
      ? undefined
      : 'Renseigne reps et charge avant de valider';

  const [missedReserve, setMissedReserve] = useState(0);
  const needsReserve = firstDay && !entry.done && entry.rpe === null;

  const [justChecked, setJustChecked] = useState(false);
  // Le décochage avait le retour haptique mais aucun retour visuel :
  // la coche s'éteignait, sans geste. Elle se rétracte désormais (`tick-unpop`).
  const [justUnchecked, setJustUnchecked] = useState(false);
  const prevDone = useRef(entry.done);
  useEffect(() => {
    if (entry.done && !prevDone.current) {
      setJustChecked(true);
      triggerHaptic('set-done');
      const t = setTimeout(() => setJustChecked(false), 600);
      prevDone.current = true;
      return () => clearTimeout(t);
    }
    if (!entry.done && prevDone.current) {
      triggerHaptic('set-undone');
      setJustUnchecked(true);
      const t = setTimeout(() => setJustUnchecked(false), 260);
      prevDone.current = false;
      return () => clearTimeout(t);
    }
    prevDone.current = entry.done;
  }, [entry.done]);

  return (
    <div
      data-testid={`set-row-${index}`}
      data-done={entry.done ? 'true' : 'false'}
      className={cn(
        'rounded-lg border px-2 py-2 text-sm transition-colors duration-300',
        // Série validée = VERT (« c'est fait »), plus de rouge (réservé
        // aux problèmes dans la grille sémantique).
        entry.done
          ? 'border-green-700/70 bg-green-900/25'
          : 'border-anthracite-700 bg-anthracite-900/70',
        justChecked && 'motion-safe:animate-validate-flash',
      )}
    >
      {/* Rangée haute : Série N · reps · kg · ✓, tous alignés
          sur la même hauteur. Reps et kg ont des +/-. Le tick ✓ est à
          droite et atteignable du pouce. */}
      <div className="flex items-end gap-1.5">
        <div className="flex w-10 shrink-0 flex-col gap-0.5 max-[379px]:w-8">
          <span className="text-[11px] uppercase tracking-wide text-anthracite-300">
            série
          </span>
          <span
            className={cn(
              'flex h-11 items-center justify-center font-display text-base leading-none tabular-nums tracking-wide',
              entry.done ? 'text-green-500' : 'text-anthracite-200',
            )}
          >
            {index + 1}
          </span>
        </div>

        <div data-testid={`field-values-${index}`} className="flex min-w-0 flex-[2] gap-1.5">
          <Stepper
            testId={`reps-${index}`}
            label={unilateral ? 'reps/côté' : 'reps'}
            value={entry.reps}
            placeholder={repsRange}
            step={1}
            min={0}
            max={REPS_MAX}
            disabled={disableInputs}
            recalibrated={repsRecalibrated}
            calling={calling && !askLoad}
            onChange={(v) => onChange({ reps: v })}
          />

          <LoadField
            index={index}
            load={effectiveLoad}
            bodyweightOnly={bodyweightOnly}
            disabled={disableInputs}
            recalibrated={loadRecalibrated}
            placeholder={current ? '?' : undefined}
            asking={askLoad}
            calling={calling}
            onChange={(v) => onChange({ load_kg: v })}
          />
        </div>

        <div className="flex shrink-0 flex-col gap-0.5">
          <span className="text-[11px] uppercase tracking-wide text-anthracite-300 opacity-0">
            .
          </span>
          <button
            type="button"
            data-testid={`toggle-done-${index}`}
            aria-label={entry.done ? 'Annuler la série (déverrouille la saisie)' : 'Valider la série'}
            title={checkTitle}
            disabled={disableCheck}
            onClick={() =>
              needsReserve
                ? setMissedReserve((n) => n + 1)
                : onChange({ done: !entry.done })
            }
            className={cn(
              'flex h-11 w-11 items-center justify-center rounded-full text-lg transition-all duration-200 active:scale-95',
              entry.done
                ? 'bg-gradient-to-b from-green-600 to-green-800 text-white shadow-glow-green'
                : disableCheck
                  ? 'cursor-not-allowed bg-anthracite-800 text-anthracite-400'
                  : 'bg-anthracite-700 text-anthracite-300 hover:text-white',
              justChecked && 'motion-safe:animate-tick-pop',
              justUnchecked && 'motion-safe:animate-tick-unpop',
            )}
          >
            ✓
          </button>
        </div>
      </div>

      {/* Rangée basse : slider RPE 6→10, dégradé sang à gauche
          du curseur (atteint le vif à RPE 10), grisé à droite. La valeur
          courante s'affiche à côté du label + la cible si fournie. */}
      <RpeSlider
        // Remonté à chaque essai : le battement repart.
        key={missedReserve}
        calling={missedReserve > 0 && needsReserve}
        index={index}
        value={entry.rpe}
        disabled={disableInputs}
        onChange={(v) => onChange({ rpe: v })}
      />
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// Stepper : input numérique encadré par boutons - / +
// ─────────────────────────────────────────────────────────────────────────────

interface StepperProps {
  readonly testId: string;
  readonly label: string;
  readonly value: number | null;
  readonly placeholder?: string;
  readonly step: number;
  readonly min: number;
  readonly max?: number;
  readonly disabled: boolean;
  readonly recalibrated: boolean;
  readonly calling: boolean;
  readonly onChange: (v: number | null) => void;
}

function Stepper({
  testId,
  label,
  value,
  placeholder,
  step,
  min,
  max,
  disabled,
  recalibrated,
  calling,
  onChange,
}: StepperProps) {
  const flash = recalibrated ? FIELD_FLASH : undefined;

  function clamp(v: number): number {
    if (Number.isNaN(v)) return min;
    if (v < min) return min;
    if (max !== undefined && v > max) return max;
    return Math.round(v * 1000) / 1000;
  }

  function bump(delta: number) {
    const base = value ?? min;
    onChange(clamp(base + delta));
  }

  const displayValue = value === null ? '' : String(value);
  // Case vide : rien à diminuer (« − » y écrivait 0).
  const isAtMin = value === null || value <= min;
  const isAtMax = value !== null && max !== undefined && value >= max;

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5" data-testid={`field-${testId}`}>
      <span className="whitespace-nowrap text-[11px] uppercase tracking-wide text-anthracite-300">
        {label}
      </span>
      <div
        className={cn(
          'flex h-11 items-stretch overflow-hidden rounded border border-anthracite-700',
          calling && CALL,
        )}
      >
        <button
          type="button"
          data-testid={`stepper-dec-${testId}`}
          aria-label={`Diminuer ${label}`}
          disabled={disabled || isAtMin}
          onClick={() => bump(-step)}
          className={cn(
            'flex w-8 shrink-0 items-center justify-center bg-anthracite-800 max-[379px]:w-7 text-base text-anthracite-200 transition active:scale-95 disabled:cursor-not-allowed disabled:text-anthracite-400',
            flash,
          )}
        >
          −
        </button>
        <input
          data-testid={`input-${testId}`}
          type="number"
          inputMode={step < 1 ? 'decimal' : 'numeric'}
          step={step}
          min={min}
          max={max}
          disabled={disabled}
          value={displayValue}
          placeholder={placeholder}
          onFocus={selectOnFocus}
          onChange={(e) => {
            const raw = e.target.value;
            if (raw === '') {
              onChange(null);
              return;
            }
            const parsed = Number.parseFloat(raw);
            if (!Number.isFinite(parsed)) {
              onChange(null);
              return;
            }
            if (max !== undefined && parsed > max) return;
            onChange(clamp(parsed));
          }}
          className={cn(
            'min-w-0 flex-1 border-x border-anthracite-700 bg-anthracite-800 px-0 text-center text-sm font-semibold tabular-nums text-white outline-none transition placeholder:text-xs placeholder:font-normal max-[379px]:placeholder:text-[11px] placeholder:tracking-tight placeholder:text-anthracite-300 focus:border-sang-700/50 disabled:opacity-60',
            flash,
          )}
        />
        <button
          type="button"
          data-testid={`stepper-inc-${testId}`}
          aria-label={`Augmenter ${label}`}
          disabled={disabled || isAtMax}
          onClick={() => bump(step)}
          className={cn(
            'flex w-8 shrink-0 items-center justify-center bg-anthracite-800 max-[379px]:w-7 text-base text-anthracite-200 transition active:scale-95 disabled:cursor-not-allowed disabled:text-anthracite-400',
            flash,
          )}
        >
          +
        </button>
      </div>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// LoadField : Stepper kg + variantes BW
// ─────────────────────────────────────────────────────────────────────────────

interface LoadFieldProps {
  readonly index: number;
  readonly load: number | null;
  readonly bodyweightOnly: boolean;
  readonly disabled: boolean;
  readonly recalibrated: boolean;
  readonly placeholder?: string;
  readonly asking: boolean;
  readonly calling: boolean;
  readonly onChange: (v: number | null) => void;
}

function LoadField({
  index,
  load,
  bodyweightOnly,
  disabled,
  ...kilos
}: LoadFieldProps) {
  if (bodyweightOnly) {
    return (
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="text-[11px] uppercase tracking-wide text-anthracite-300">
          charge
        </span>
        <div
          data-testid={`bw-badge-${index}`}
          className="flex h-11 items-center justify-center rounded border border-anthracite-700 bg-anthracite-800/60 px-1 text-center text-[11px] font-medium uppercase tracking-wide text-anthracite-200"
        >
          Poids du corps
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5" data-testid={`field-load-${index}`}>
      <span className="text-[11px] uppercase tracking-wide text-anthracite-300">
        kg
      </span>
      <KgStepper index={index} value={load} disabled={disabled} {...kilos} />
    </div>
  );
}

type KgStepperProps = Omit<LoadFieldProps, 'load' | 'bodyweightOnly'> & {
  readonly value: number | null;
};

function KgStepper({
  index,
  value,
  disabled,
  recalibrated,
  placeholder,
  asking,
  calling,
  onChange,
}: KgStepperProps) {
  // +/- sur kg toujours en pas de 1 kg, indépendamment de l'inc_kg
  // de l'exo. Si l'user appuie sur "+", il s'attend à voir la charge augmenter
  // de 1 — pas de 1,25 ni de 2,5. Un "+" qui ne fait pas +1 est déroutant.
  // L'incrément spécifique à l'équipement reste utilisé par le moteur pour
  // les prescriptions (cf. `neighbourLoads`).
  const STEP = 1;

  function bump(delta: number) {
    const base = value ?? 0;
    const next = Math.min(LOAD_MAX_KG, Math.max(0, Math.round((base + delta) * 100) / 100));
    onChange(next);
  }

  const displayValue = value === null ? '' : String(value);
  // Case vide : rien à diminuer (« − » y écrivait 0).
  const isAtMin = value === null || value <= 0;
  const flash = recalibrated ? FIELD_FLASH : undefined;

  return (
    <div
      data-asking={asking || undefined}
      className={cn(
        'flex h-11 items-stretch overflow-hidden rounded border',
        asking ? 'border-blue-400/75 bg-blue-900/35' : 'border-anthracite-700',
        calling && CALL,
      )}
    >
      <button
        type="button"
        data-testid={`stepper-dec-load-${index}`}
        aria-label="Diminuer la charge"
        disabled={disabled || isAtMin}
        onClick={() => bump(-STEP)}
        className={cn(
          'flex w-8 shrink-0 items-center justify-center bg-anthracite-800 max-[379px]:w-7 text-base text-anthracite-200 transition active:scale-95 disabled:cursor-not-allowed disabled:text-anthracite-400',
          flash,
        )}
      >
        −
      </button>
      <input
        data-testid={`input-load-${index}`}
        type="number"
        inputMode="decimal"
        step={0.5}
        disabled={disabled}
        value={displayValue}
        placeholder={placeholder}
        onFocus={selectOnFocus}
        onChange={(e) => {
          const raw = e.target.value;
          if (raw === '') {
            onChange(null);
            return;
          }
          const parsed = Number.parseFloat(raw);
          if (parsed > LOAD_MAX_KG) return;
          onChange(Number.isFinite(parsed) ? parsed : null);
        }}
        className={cn(
          'min-w-0 flex-1 border-x border-anthracite-700 bg-anthracite-800 px-0 text-center text-sm font-semibold tabular-nums text-white shadow-[inset_0_1px_2px_0_rgba(0,0,0,0.35)] outline-none transition placeholder:text-xs placeholder:font-normal placeholder:text-anthracite-300 focus:border-sang-700/50 disabled:opacity-60',
          flash,
        )}
      />
      <button
        type="button"
        data-testid={`stepper-inc-load-${index}`}
        aria-label="Augmenter la charge"
        disabled={disabled}
        onClick={() => bump(STEP)}
        className={cn(
          'flex w-8 shrink-0 items-center justify-center bg-anthracite-800 max-[379px]:w-7 text-base text-anthracite-200 transition active:scale-95 disabled:cursor-not-allowed disabled:text-anthracite-400',
          flash,
        )}
      >
        +
      </button>
    </div>
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// RpeSlider : slider de RPE avec dégradé sang à gauche du curseur
// ─────────────────────────────────────────────────────────────────────────────

interface RpeSliderProps {
  readonly index: number;
  readonly value: number | null;
  readonly disabled: boolean;
  readonly calling: boolean;
  readonly onChange: (v: number | null) => void;
}

function RpeSlider({ index, value, disabled, calling, onChange }: RpeSliderProps) {
  // Curseur sur-mesure, refondu : le POUCE (thumb) est
  // l'unique poignée de drag. La piste est totalement inerte au pointeur — un
  // tap ne pose plus aucune valeur, et le scroll vertical de la page passe
  // librement par-dessus la barre. Pour régler sa Réserve, l'utilisateur
  // attrape le pouce là où il est et le glisse jusqu'au cran voulu. Le pouce
  // porte `touch-action: none` (drag fluide, jamais hijacké par le scroll) et
  // une zone de prise élargie (~44 px, pseudo `before`) sans grossir son rendu.
  // L'`<input type=range>` natif reste caché (`pointer-events:none`) pour
  // l'a11y clavier (flèches) + le pilotage e2e (`fill`). Thumb et libellés
  // partagent le même repère % → alignement exact des crans.
  // Jamais touché (`null`) : « ? » et rond en pointillé, posé à gauche.
  const rpe = value ?? RPE_MIN;
  const pct = ((rpe - RPE_MIN) / (RPE_MAX - RPE_MIN)) * 100;

  const trackRef = useRef<HTMLDivElement | null>(null);
  /** Où le doigt s'est posé ; `null` : pas de geste en cours. */
  const startX = useRef<number | null>(null);
  const moved = useRef(false);

  function valueFromClientX(clientX: number): number {
    const el = trackRef.current;
    if (el === null) return rpe;
    const rect = el.getBoundingClientRect();
    const ratio = rect.width > 0 ? (clientX - rect.left) / rect.width : 0;
    const clamped = Math.min(1, Math.max(0, ratio));
    const snapped =
      Math.round((RPE_MIN + clamped * (RPE_MAX - RPE_MIN)) / RPE_STEP) * RPE_STEP;
    return Math.min(RPE_MAX, Math.max(RPE_MIN, snapped));
  }

  function onThumbPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
    if (disabled) return;
    startX.current = e.clientX;
    moved.current = false;
    // Un simple toucher du rond répond « 4+ ».
    if (value === null) onChange(RPE_MIN);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* capture best-effort */
    }
  }
  function onThumbPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (disabled || startX.current === null) return;
    // Un doigt posé tremble : ce n'est pas encore un glissement.
    if (!moved.current && Math.abs(e.clientX - startX.current) < DRAG_MIN_PX) return;
    moved.current = true;
    const v = valueFromClientX(e.clientX);
    if (v !== value) onChange(v);
  }
  function onThumbPointerEnd(e: ReactPointerEvent<HTMLDivElement>) {
    if (startX.current === null) return;
    startX.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
  }

  return (
    <div className={cn('mt-3 rounded-lg px-1', calling && CALL)} data-testid={`field-reserve-${index}`}>
      <div className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wide text-anthracite-300">
          reps encore possibles
        </span>
        <span
          data-testid={`rpe-value-${index}`}
          className="font-display text-base leading-none tabular-nums tracking-wide text-white"
        >
          {value === null ? '?' : reserveLabel(value)}
        </span>
      </div>

      {/* px-2.5 = marge pour que le thumb et les libellés aux extrêmes (0 %/100 %)
          ne soient pas rognés (le thumb déborde de sa moitié via -translate-x). */}
      <div className={cn('relative px-2.5', disabled && 'opacity-50')}>
        <div
          ref={trackRef}
          className={cn(
            'relative h-3 w-full select-none rounded-full border border-anthracite-700',
            disabled && 'cursor-not-allowed',
          )}
        >
          {/* Dégradé plein : la couleur à une position donnée ne dépend pas du
              remplissage (constante le long de la piste). */}
          {value !== null && (
            <div className="absolute inset-0 rounded-full bg-gradient-to-r from-sang-900 to-sang-500" />
          )}
          {/* Partie « non atteinte » (réserve plus grande) à droite du thumb. */}
          <div
            aria-hidden="true"
            className="absolute inset-y-0 right-0 rounded-r-full bg-anthracite-800"
            style={{ left: `${pct}%` }}
          />
          {/* Thumb = unique poignée de drag. Zone de prise élargie
              ~44 px via le pseudo `before` transparent (sans grossir le rendu) ;
              `touch-none` pour un drag fluide. Tout le reste de la barre reste
              scrollable. */}
          <div
            aria-hidden="true"
            onPointerDown={disabled ? undefined : onThumbPointerDown}
            onPointerMove={disabled ? undefined : onThumbPointerMove}
            onPointerUp={disabled ? undefined : onThumbPointerEnd}
            onPointerCancel={disabled ? undefined : onThumbPointerEnd}
            className={cn(
              "absolute top-1/2 h-5 w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 before:absolute before:-inset-3 before:content-['']",
              value === null
                ? 'border-dashed border-anthracite-200 bg-anthracite-900'
                : 'border-sang-600 bg-white shadow-[0_1px_4px_rgba(0,0,0,0.5)]',
              disabled
                ? 'cursor-not-allowed'
                : 'cursor-grab touch-none transition-transform active:scale-110 active:cursor-grabbing',
            )}
            style={{ left: `${pct}%` }}
          />
          {/* Input natif caché : a11y clavier + pilotage e2e (`fill`).
              `pointer-events:none` → ne capte aucun tap/clic. */}
          <input
            data-testid={`rpe-slider-${index}`}
            data-rpe={value ?? undefined}
            type="range"
            min={RPE_MIN}
            max={RPE_MAX}
            step={RPE_STEP}
            value={rpe}
            disabled={disabled}
            onChange={(e) => {
              const v = Number.parseFloat(e.target.value);
              onChange(Number.isFinite(v) ? v : null);
            }}
            style={{ pointerEvents: 'none' }}
            className="absolute inset-0 h-full w-full opacity-0"
            aria-label={'Reps encore possibles\u00a0: de 4+ (facile) à 0 (échec)'}
            aria-valuetext={value === null ? 'pas encore répondu' : reserveLabel(value)}
          />
        </div>

        <div
          aria-hidden="true"
          className="relative mt-1.5 h-4 text-[11px] leading-4 tabular-nums text-anthracite-300"
        >
          {RESERVE_TICKS.map((t) => (
            <span key={t.label} className="absolute -translate-x-1/2" style={{ left: `${t.pct}%` }}>
              {t.label}
            </span>
          ))}
        </div>
      </div>
    </div>
  );
}
