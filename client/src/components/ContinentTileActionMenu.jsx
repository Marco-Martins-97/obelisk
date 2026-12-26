import { useEffect, useRef } from 'react';
import SpriteIcon from './SpriteIcon.jsx';

const MENU_MARGIN_PX = 8;
const DEFAULT_WIDTH = 304;
const DEFAULT_HEIGHT = 278;

const TONE_CLASSES = {
  amber: 'border-amber-500/70 bg-amber-950/85 text-amber-200 hover:bg-amber-900/90',
  emerald: 'border-emerald-600/70 bg-emerald-950/85 text-emerald-200 hover:bg-emerald-900/90',
  sky: 'border-sky-600/70 bg-sky-950/85 text-sky-200 hover:bg-sky-900/90',
  cyan: 'border-cyan-600/70 bg-cyan-950/85 text-cyan-200 hover:bg-cyan-900/90',
  purple: 'border-purple-600/70 bg-purple-950/85 text-purple-200 hover:bg-purple-900/90',
  rose: 'border-rose-600/75 bg-rose-950/85 text-rose-200 hover:bg-rose-900/90',
  slate: 'border-slate-700/80 bg-slate-900/90 text-slate-200 hover:bg-slate-800',
};

/**
 * Single slot button inside the hollow-center 3×3 Continent radial context menu.
 */
function ContinentRadialSlot({ slot }) {
  if (!slot) {
    return (
      <div
        aria-hidden="true"
        className="flex h-[74px] flex-col items-center justify-center rounded-lg border border-dashed border-slate-800/70 bg-slate-950/35 text-[10px] text-slate-600"
      >
        —
      </div>
    );
  }

  return (
    <button
      type="button"
      role="menuitem"
      disabled={slot.disabled}
      onClick={slot.onClick}
      className={`flex h-[74px] flex-col items-center justify-center gap-0.5 rounded-lg border px-1.5 text-center shadow-lg backdrop-blur transition ${
        slot.disabled
          ? 'cursor-not-allowed border-slate-800/80 bg-slate-950/70 text-slate-500'
          : (TONE_CLASSES[slot.tone] ?? TONE_CLASSES.slate)
      }`}
    >
      {slot.icon && <SpriteIcon sheet="overlays" name={slot.icon} size={18} />}
      <span className="max-w-full truncate text-[11px] font-semibold leading-tight">
        {slot.label}
      </span>
      {slot.sublabel && (
        <span className="max-w-full truncate font-mono text-[9px] leading-tight opacity-80">
          {slot.sublabel}
        </span>
      )}
    </button>
  );
}

/**
 * Hollow-center 3×3 radial context menu (`[[1,1,1],[1,0,1],[1,1,1]]`) for Continent Map tiles.
 * Opens first on right-click and launches the selected action or `ContinentExpeditionModal`
 * pre-configured for that mission.
 *
 * @param {object} props
 * @param {{ x: number, y: number, tile: object, clientX: number, clientY: number } | null} props.menuState
 * @param {{ x: number, y: number }} props.spawnTile
 * @param {Array<{ x: number, y: number }>} [props.ownedTerritories=[]]
 * @param {Array<{ x: number, y: number }>} [props.abandonedCoords=[]]
 * @param {Array<object>} [props.otherVillages=[]]
 * @param {number} [props.continentSize=100]
 * @param {Uint8Array | Array<number> | null} [props.continentFogMask=null]
 * @param {boolean} [props.showFog=true]
 * @param {boolean} [props.testMode=false]
 * @param {boolean} [props.isAbandoned=false]
 * @param {(payload: { tile: object, missionType: string, focusUnitId?: string | null }) => void} props.onOpenMission
 * @param {(coords: { x: number, y: number }) => void} [props.onOpenVillage]
 * @param {() => void} [props.onSwitchToTerritory]
 * @param {(coords: { x: number, y: number }) => void} [props.onTestCreateSettlement]
 * @param {(ownerUsername: string, relation: 'neutral' | 'ally' | 'enemy') => void} [props.onSetDiplomacy]
 * @param {() => void} props.onClose
 * @returns {import('react').JSX.Element | null}
 */
export default function ContinentTileActionMenu({
  menuState,
  spawnTile,
  ownedTerritories = [],
  abandonedCoords = [],
  otherVillages = [],
  continentSize = 100,
  continentFogMask = null,
  showFog = true,
  testMode = false,
  isAbandoned = false,
  onOpenMission,
  onOpenVillage = null,
  onSwitchToTerritory = null,
  onTestCreateSettlement = null,
  onSetDiplomacy = null,
  onClose,
}) {
  const menuRef = useRef(null);

  useEffect(() => {
    if (!menuState) return undefined;
    const onPointerDown = (e) => {
      if (menuRef.current && !menuRef.current.contains(e.target)) {
        onClose();
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [menuState, onClose]);

  if (!menuState?.tile) return null;

  const vw = typeof window !== 'undefined' ? window.innerWidth || 1024 : 1024;
  const vh = typeof window !== 'undefined' ? window.innerHeight || 768 : 768;
  const left = Math.max(MENU_MARGIN_PX, Math.min(vw - DEFAULT_WIDTH - MENU_MARGIN_PX, menuState.clientX - DEFAULT_WIDTH / 2));
  const top = Math.max(MENU_MARGIN_PX, Math.min(vh - DEFAULT_HEIGHT - MENU_MARGIN_PX, menuState.clientY - DEFAULT_HEIGHT / 2));
  const posStyle = { left: `${left}px`, top: `${top}px` };

  const { tile } = menuState;
  const coordKey = `${tile.x},${tile.y}`;
  const isTargetExplored =
    !showFog ||
    !continentFogMask ||
    continentFogMask[tile.y * continentSize + tile.x] === 1;
  const isSelfTile = tile.x === spawnTile.x && tile.y === spawnTile.y;
  const isOwnedTarget = (ownedTerritories ?? []).some((t) => `${t.x},${t.y}` === coordKey);
  const isOtherOwnedTarget = isOwnedTarget && !isSelfTile;
  const isAbandonedTarget = (abandonedCoords ?? []).some((a) => `${a.x},${a.y}` === coordKey);
  const otherVillageTarget =
    (otherVillages ?? []).find((v) => `${v.x},${v.y}` === coordKey) ?? null;
  const targetRelation = otherVillageTarget?.relation ?? 'neutral';
  const isAllyBlocked = Boolean(otherVillageTarget) && targetRelation === 'ally';

  // 8 outer slots: [TL, T, TR, L, R, BL, B, BR]
  const slots = [null, null, null, null, null, null, null, null];
  let centerTitle;
  let headerLabel;

  if (isSelfTile) {
    centerTitle = 'HOME';
    headerLabel = `Current Village (${tile.x}, ${tile.y})`;
    slots[1] = {
      label: 'Open Territory',
      sublabel: 'Manage Village',
      icon: 'mission_build',
      tone: 'sky',
      onClick: () => {
        onSwitchToTerritory?.();
        onClose();
      },
    };
  } else if (isOtherOwnedTarget) {
    centerTitle = 'COLONY';
    headerLabel = `My Colony (${tile.x}, ${tile.y})`;
    slots[1] = {
      label: 'Open Village',
      sublabel: 'Switch View',
      icon: 'mission_build',
      tone: 'sky',
      onClick: () => {
        onOpenVillage?.({ x: tile.x, y: tile.y });
        onClose();
      },
    };
    slots[3] = {
      label: 'Send Resources',
      sublabel: 'Cargo Convoy',
      icon: 'mission_caravan',
      tone: 'emerald',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'send_resources' }),
    };
    slots[4] = {
      label: 'Send Support',
      sublabel: 'Station Units',
      icon: 'mission_team',
      tone: 'amber',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'support' }),
    };
  } else if (!isTargetExplored) {
    centerTitle = 'FOG';
    headerLabel = `Unexplored (${tile.x}, ${tile.y})`;
    slots[1] = {
      label: 'Explore',
      sublabel: 'Reveal 3×3',
      icon: 'mission_expedition',
      tone: 'cyan',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'explore' }),
    };
  } else if (tile.isObelisk) {
    centerTitle = 'OBELISK';
    headerLabel = `The Obelisk (${tile.x}, ${tile.y})`;
    slots[1] = {
      label: 'Send Expedition',
      sublabel: '3 Depths',
      icon: 'mission_expedition',
      tone: 'amber',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'obelisk' }),
    };
  } else if (tile.isRuin) {
    centerTitle = 'RUINS';
    headerLabel = `Ancient Ruins (${tile.x}, ${tile.y})`;
    slots[1] = {
      label: 'Send Expedition',
      sublabel: 'Loot Ruins',
      icon: 'mission_expedition',
      tone: 'purple',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'explore' }),
    };
  } else if (otherVillageTarget) {
    centerTitle = targetRelation.toUpperCase();
    headerLabel = `@${otherVillageTarget.ownerUsername ?? 'Player'} (${tile.x}, ${tile.y})`;
    slots[1] = {
      label: 'Send Attack',
      sublabel: isAllyBlocked ? 'Ally Locked' : 'Siege / Spy-only',
      icon: 'mission_attack',
      tone: 'rose',
      disabled: isAbandoned || isAllyBlocked,
      onClick: () => onOpenMission({ tile, missionType: 'war_attack' }),
    };
    slots[3] = {
      label: 'Send Resources',
      sublabel: 'Tribute / Gift',
      icon: 'mission_caravan',
      tone: 'emerald',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'send_resources' }),
    };
    slots[4] = {
      label: 'Quick Spy',
      sublabel: 'Spies Only',
      icon: 'mission_spy',
      tone: 'cyan',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'war_attack', focusUnitId: 'spy' }),
    };
  } else if (isAbandonedTarget) {
    centerTitle = 'ABANDONED';
    headerLabel = `Abandoned Village (${tile.x}, ${tile.y})`;
    slots[1] = {
      label: 'Send Attack',
      sublabel: 'Loot / Loyalty 0',
      icon: 'mission_attack',
      tone: 'rose',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'war_attack' }),
    };
  } else {
    centerTitle = 'LAND';
    headerLabel = `Empty Tile (${tile.x}, ${tile.y})`;
    slots[1] = {
      label: 'Explore',
      sublabel: 'Survey / Raid',
      icon: 'mission_expedition',
      tone: 'cyan',
      disabled: isAbandoned,
      onClick: () => onOpenMission({ tile, missionType: 'explore' }),
    };
    if (tile.buildable) {
      slots[3] = {
        label: 'Set Colony',
        sublabel: 'Copper T2',
        icon: 'mission_build',
        tone: 'emerald',
        disabled: isAbandoned,
        onClick: () => onOpenMission({ tile, missionType: 'colonize' }),
      };
      if (testMode && onTestCreateSettlement) {
        slots[4] = {
          label: 'Instant Settle',
          sublabel: 'Test Mode',
          icon: 'mission_build',
          tone: 'amber',
          onClick: () => {
            onTestCreateSettlement({ x: tile.x, y: tile.y });
            onClose();
          },
        };
      }
    }
  }

  return (
    <div
      ref={menuRef}
      role="menu"
      aria-label={`Continent tile actions for (${tile.x}, ${tile.y})`}
      style={posStyle}
      className="fixed z-50 w-[304px] space-y-1.5 rounded-xl border border-slate-700/90 bg-slate-950/95 p-2 text-xs text-slate-100 shadow-2xl backdrop-blur"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-800 pb-1">
        <span className="truncate font-semibold text-amber-300">{headerLabel}</span>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close continent menu"
          className="rounded px-1.5 py-0.5 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          ×
        </button>
      </div>

      {otherVillageTarget && onSetDiplomacy && otherVillageTarget.ownerUsername && (
        <div className="flex items-center justify-between gap-1 rounded border border-slate-800 bg-slate-900/70 px-1.5 py-1 text-[10px]">
          <span className="text-slate-400">Diplomacy:</span>
          <div className="flex gap-1">
            {['neutral', 'ally', 'enemy'].map((rel) => (
              <button
                key={rel}
                type="button"
                onClick={() => onSetDiplomacy(otherVillageTarget.ownerUsername, rel)}
                className={`rounded border px-1.5 py-0.5 capitalize ${
                  targetRelation === rel
                    ? rel === 'ally'
                      ? 'border-sky-400 bg-sky-500/20 font-semibold text-sky-200'
                      : rel === 'enemy'
                        ? 'border-rose-400 bg-rose-500/20 font-semibold text-rose-200'
                        : 'border-amber-400 bg-amber-500/20 font-semibold text-amber-200'
                    : 'border-slate-700 bg-slate-950 text-slate-400 hover:text-slate-200'
                }`}
              >
                {rel}
              </button>
            ))}
          </div>
        </div>
      )}

      <div className="grid grid-cols-3 gap-1.5">
        <ContinentRadialSlot slot={slots[0]} />
        <ContinentRadialSlot slot={slots[1]} />
        <ContinentRadialSlot slot={slots[2]} />
        <ContinentRadialSlot slot={slots[3]} />
        <div
          aria-hidden="true"
          className="flex h-[74px] flex-col items-center justify-center rounded-lg border-2 border-amber-500/80 bg-amber-950/25 px-1 text-center"
        >
          <span className="font-mono text-[10px] font-bold text-amber-200">
            ({tile.x}, {tile.y})
          </span>
          <span className="text-[9px] font-semibold tracking-wider text-slate-400">
            {centerTitle}
          </span>
        </div>
        <ContinentRadialSlot slot={slots[4]} />
        <ContinentRadialSlot slot={slots[5]} />
        <ContinentRadialSlot slot={slots[6]} />
        <ContinentRadialSlot slot={slots[7]} />
      </div>
    </div>
  );
}
