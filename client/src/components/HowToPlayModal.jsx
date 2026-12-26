import { useEffect, useId, useRef, useState } from 'react';

const GUIDE_TABS = Object.freeze([
  { id: 'basics', label: 'Basics & Survival' },
  { id: 'ages', label: 'Buildings & Ages' },
  { id: 'economy', label: 'Farming & Economy' },
  { id: 'endgame', label: 'Military & Endgame' },
  { id: 'controls', label: 'Controls & Sandbox' },
]);

/**
 * Tabbed How-to-Play guide modal covering Stone through Steel Age systems:
 * survival, previous-tier & multi-line crafting, Farmstead zones, Water Barrels,
 * Regional Caravan animal/water trade, Ruins, Obelisk raids, and Sandbox tools.
 *
 * @param {object} props
 * @param {boolean} props.isOpen
 * @param {() => void} props.onClose
 * @returns {import('react').JSX.Element}
 */
export default function HowToPlayModal({ isOpen, onClose }) {
  const dialogRef = useRef(null);
  const titleId = useId();
  const [activeTab, setActiveTab] = useState('basics');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;

    if (isOpen && !dialog.open) {
      if (typeof dialog.showModal === 'function') {
        dialog.showModal();
      } else {
        dialog.setAttribute('open', '');
      }
    } else if (!isOpen && dialog.open) {
      if (typeof dialog.close === 'function') {
        dialog.close();
      } else {
        dialog.removeAttribute('open');
      }
    }
  }, [isOpen]);

  return (
    <dialog
      ref={dialogRef}
      closedby="any"
      aria-labelledby={titleId}
      onClose={onClose}
      className="m-auto w-full max-w-2xl rounded-xl border border-slate-700 bg-slate-900 p-5 text-slate-100 shadow-2xl backdrop:bg-slate-950/75"
    >
      {isOpen ? (
        <div className="space-y-3 text-xs leading-relaxed">
          <div className="flex items-center justify-between border-b border-slate-800 pb-2.5">
            <h2 id={titleId} className="text-base font-bold text-amber-300">
              How to Play Obelisk (Stone → Steel Age)
            </h2>
            <button
              type="button"
              onClick={onClose}
              className="rounded-md border border-slate-700 bg-slate-950 px-2.5 py-1 text-slate-300 hover:bg-slate-800 hover:text-white"
            >
              Close
            </button>
          </div>

          <div
            role="tablist"
            aria-label="How to Play sections"
            className="flex flex-wrap gap-1.5 border-b border-slate-800 pb-2"
          >
            {GUIDE_TABS.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md border px-2.5 py-1 font-medium transition ${
                    active
                      ? 'border-amber-500/70 bg-amber-500/20 text-amber-200'
                      : 'border-slate-800 bg-slate-950 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          <div className="max-h-[60vh] space-y-2.5 overflow-y-auto pr-1 text-slate-300">
            {activeTab === 'basics' && (
              <>
                <section>
                  <h3 className="font-semibold text-amber-200">1. Starter Settlement Cross</h3>
                  <p>
                    Every settlement begins with a 5-building starter cross around <strong>Main (12, 12)</strong>:
                    <strong> Main Hall</strong> (Age controller), <strong>Tent</strong> (Max Pop),{' '}
                    <strong>Campfire Yard</strong> (Unit training), <strong>Underground Pit</strong> (Storage),
                    and <strong>Lined Water Pit</strong> (Water reserve).
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">2. Auto-Feeding (FEFO), Rats &amp; Water Jars</h3>
                  <p>
                    Daily order is <strong>Villager FEFO → Rats → Overnight Spoilage</strong>. Only active{' '}
                    <strong>Pop Used</strong> consumes <strong>1 Food + 1 Water Jar</strong>/day (4 real hours at 6×).
                    Keep average building condition at <strong>≥70%</strong> to prevent Rats (up to{' '}
                    <strong>5,000</strong> rats; 10 rats eat 1 food/day); upgrading any building restores it to{' '}
                    <strong>100%</strong>. Cook Rich Meals (<strong>Hunter&apos;s Stew</strong>,{' '}
                    <strong>Meat Pie</strong>, <strong>Seafood Platter</strong>, <strong>Royal Banquet</strong>) for
                    high nutrition.
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">3. Starvation, Degradation &amp; Protection</h3>
                  <p>
                    Missing rations stack <strong>Hunger I–III → Sickness → Death</strong>. Active buildings get a
                    3-day grace buffer before losing <strong>1%/day</strong> condition (<strong>2%/day</strong>{' '}
                    in Winter). Protect structures inside your <strong>City Wall</strong> (1 → 5 → 9 → 13 → 21 → 49
                    Capital zone; daily decay to 0% floor) or <strong>Watchtower</strong> auras (9 → 13 → 21 tiles).
                    Average condition below 20% for <strong>5 consecutive days</strong> abandons the village; manage
                    repairs inside <strong>MAIN</strong> using <strong>2-column Repair Cards</strong> (pinned Wall,
                    filters, batch select/repair).
                  </p>
                </section>
              </>
            )}

            {activeTab === 'ages' && (
              <>
                <section>
                  <h3 className="font-semibold text-amber-200">1. Age Progression &amp; Previous-Tier Builds</h3>
                  <p>
                    Smelting <strong>Copper → Bronze → Iron → Steel Ingots</strong> unlocks Ages 2–5 on your{' '}
                    <strong>Main Hall</strong>. Research <strong>Woven Baskets</strong> at the{' '}
                    <strong>Firepit</strong> to double Gatherer/Hunter carry capacity (32/28) and unlock{' '}
                    <strong>Caravans</strong>. New buildings default to your current Age, while the{' '}
                    <strong>Build</strong> menu&apos;s <strong>T1..T5</strong> pills let you place any earlier unlocked
                    tier (such as <strong>Workshop T2</strong> without planks) and upgrade later. Unlocking any tech
                    displays an achievement toast, and upgrading buildings previews exact speed, line, yield, and
                    unlock gains.
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">2. Multi-Line Parallel Crafting (T4 &amp; T5)</h3>
                  <p>
                    Crafting buildings (<strong>Kitchen</strong>, <strong>Kiln</strong>, <strong>Foundry</strong>,{' '}
                    <strong>Workshop</strong>) run <strong>1</strong> craft at a time through Bronze (T1–T3),
                    unlock <strong>2 parallel lines</strong> at Iron (T4), and <strong>3 parallel lines</strong>{' '}
                    at Steel (T5)—pulling 1 item per free lane from a single shared FIFO queue.
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">3. Contextual AoE, Academy &amp; Capital Promotion</h3>
                  <p>
                    Hovering placed extractors, Watchtowers, Farmsteads, or Build options highlights their exact{' '}
                    <strong>Area of Effect (AoE)</strong> on the map. Decrypt Ruin &amp; Obelisk codices inside an{' '}
                    <strong>Academy (T3+)</strong>. Reaching <strong>Steel Age</strong> lets you separately{' '}
                    <strong>Promote to Capital</strong> (7×7 City Zone, +15% speed, max 1 manual Capital).
                  </p>
                </section>
              </>
            )}

            {activeTab === 'economy' && (
              <>
                <section>
                  <h3 className="font-semibold text-amber-200">1. Daily Farms, Greenhouses &amp; Orchards</h3>
                  <p>
                    <strong>Farmsteads</strong> unlock an expanding placement zone (<strong>5 → 9 → 13 → 21</strong>{' '}
                    tiles) for continuously auto-producing <strong>Crop Fields</strong> (<strong>11</strong> crops incl.{' '}
                    <strong>Cotton</strong>), <strong>Greenhouses</strong> (Iron Age, max 3, <strong>±10°C</strong> temp
                    buffer), <strong>Orchards</strong>, <strong>Animal Pens</strong>, and <strong>Apiaries</strong>.
                    Output trickles live using <strong>Day/Night diurnal windows</strong> (50% when only Day or Night is
                    in range); paused plots keep their crop sprite and show the <strong>Paused</strong> badge (0/day, no
                    death). Use <strong>Harvest Field / Orchard</strong> for a 1:1 crop or fruit collect that empties
                    the plot (preserving N/P/K). Open the <strong>Farmstead</strong> to inspect combined output incl.{' '}
                    <strong>Stables + Barn Manure</strong> (Seed Vault removed). <strong>Windmills</strong> &amp;{' '}
                    <strong>Watermills</strong> run up to <strong>5</strong> parallel recipe slots and auto-switch
                    grains/fuels seamlessly. Flexible recipes auto-pick and mix ores, nuggets, grains, and fuels (raw
                    wood/sticks fuel up to <strong>Bronze</strong>; Iron/Glass/Steel+ require Coal/Charcoal), with
                    optional per-slot <code>Auto</code>/pin overrides.
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">2. Timber Camp Finds &amp; Stables Breeding</h3>
                  <p>
                    Active non-depleted <strong>Timber Camps</strong> make daily forest discoveries (15%–40%/d):
                    biome saplings, <strong>Queen Bees</strong>, wild livestock into free Pen/Stables housing, and
                    zero-casualty Wolf/Bear pelts, meat, and bones. <strong>Stables</strong> gain{' '}
                    <strong>+1 breeding slot per Tier (1–4)</strong> once you hold 2+ mature adults of a species, and
                    combine their daily Manure inside the <strong>Farmstead</strong>. Weave <strong>Cloth</strong> at
                    the <strong>Workshop</strong> from <strong>1 Wool</strong> or <strong>10 Cotton</strong>.
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">3. Water Barrels, Ports &amp; Market</h3>
                  <p>
                    Seal <strong>2 Planks + 100 Water Jars</strong> into a <strong>Water Barrel</strong> at the{' '}
                    <strong>Workshop</strong>. <strong>Ports</strong> produce fish strictly from{' '}
                    <strong>idle Fishing Boats</strong> within a combined vessel cap (<strong>6/12/20/30</strong>).{' '}
                    <strong>Regional Caravan Trade</strong> supports resources, Water Barrels, and live livestock
                    across all players (<code>@username</code>). Local <code>sizeClass</code> Barter is Sandbox-only.
                    <strong>Warehouse</strong> stores non-food goods (+ overflow food at 100% spoil);{' '}
                    <strong>Granaries</strong> store food only with tier preservation (<code>-45%</code> T2 →{' '}
                    <code>-75%</code> T5). Villagers and Rats eat Warehouse overflow food first.
                  </p>
                </section>
              </>
            )}

            {activeTab === 'endgame' && (
              <>
                <section>
                  <h3 className="font-semibold text-amber-200">1. Military Units, Refits &amp; Mythic Steels</h3>
                  <p>
                    Build <strong>1 Smithy</strong> to research independent <strong>Weapon</strong> (Attack),{' '}
                    <strong>Armor</strong> (Defense; all combat units), and <strong>Shield</strong> (Defense) tracks
                    costing <strong>1 tier material + secondary wood/leather/cloth</strong>. New recruits auto-equip
                    best unlocked gear; refit standing Barracks troops per upgraded slot. Decrypting{' '}
                    <strong>Obelisk Blueprints</strong> unlocks <strong>Black</strong> (Defense), <strong>Red</strong>{' '}
                    (Attack), and <strong>Blue</strong> (Speed/Cargo) Mythic Steel alloys &amp; division infusions.
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">2. Continent Expeditions, Ruins &amp; The Obelisk</h3>
                  <p>
                    Right-click Continent tiles to scout, raid <strong>50 Ruins</strong>, colonize empty buildable
                    land (<strong>Obelisks</strong>, <strong>Ruins</strong>, and occupied <strong>Neutral/Allied/Enemy</strong>{' '}
                    settlements cannot be colonized), or conquer Bandit-held Abandoned Villages (<strong>1 Knight</strong>{' '}
                    + rising T1–T5 attack power). <strong>The Obelisk</strong> features 3 endgame raid depths (
                    <strong>10,000 / 35,000 / 80,000</strong> Guardian Power) requiring full Steel/Mythic armies and
                    Cistern water logistics—underpowered squads are wiped out.
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">3. War, Siege, Spies, Diplomacy &amp; Reports</h3>
                  <p>
                    Unlock the <strong>Siege Yard (T4–T5)</strong> via <strong>Iron Saw</strong> to build{' '}
                    <strong>Rams</strong>, plus Ruin-unlocked <strong>Catapults</strong> and{' '}
                    <strong>Trebuchets</strong>. Train horse-free <strong>Spies</strong> at the{' '}
                    <strong>Expedition Outpost</strong> for standalone recon or embedded post-battle intel (reporting{' '}
                    <strong>remaining</strong> troops, resources, and buildings; <strong>≥75%</strong> survival unlocks
                    catapult targeting). Send simultaneous attack waves against Neutral/Enemy villages (
                    <strong>Allies</strong> are protected) to suppress walls, damage building condition (0% floor), loot
                    split storage, and lower <strong>Loyalty</strong> with <strong>Knights</strong>. Cross-village{' '}
                    <strong>Attacks</strong>, <strong>Spies</strong>, <strong>Resource Convoys</strong> (excess cargo
                    returns when target storage is full), and <strong>Support</strong> resolve asynchronously on both
                    saves. Check the 5-tab <strong>Reports</strong> modal (<code>All</code>, <code>Battles</code>,{' '}
                    <code>Spy</code>, <code>Resources</code>, <code>Support</code>) for <code>Sent/Lost/Left</code>{' '}
                    tables and fog rules (wipeouts hide all defender info). Rare seasonal <strong>Climate Events</strong>{' '}
                    periodically shift temperature, moisture, travel, and decay.
                  </p>
                </section>
              </>
            )}

            {activeTab === 'controls' && (
              <>
                <section>
                  <h3 className="font-semibold text-amber-200">1. Navigable Tile Menus &amp; Cancelling Tasks</h3>
                  <p>
                    Left-click Territory buildings to manage queues or upgrade; on the Continent map, left-click village
                    switching is disabled (use the <strong>Territory Switcher</strong>). Right-click any tile on either
                    map to open its <strong>3×3 radial menu</strong> and launch <strong>Build</strong>,{' '}
                    <strong>Team</strong>, <strong>Expeditions</strong>, <strong>Convoys</strong>,{' '}
                    <strong>Spies</strong>, or <strong>Siege Attacks</strong> in 2 steps. Task outcomes calculate at
                    the end of <strong>Traveling</strong> or <strong>Working</strong> (wipeouts clear immediately and
                    cancellation locks after resolution); loot deposits upon <strong>Returning</strong>. Most queued
                    actions can be cancelled inside their first <strong>10%</strong> duration (or anytime while queued)
                    for full refunds. Filter the <strong>Village Log</strong> by category.
                  </p>
                </section>
                <section>
                  <h3 className="font-semibold text-amber-200">2. Sandbox Tools &amp; Username Switcher</h3>
                  <p>
                    Switch to <strong>Sandbox</strong> to test custom seeds, <strong>Top &amp; Deep Stone</strong>{' '}
                    Dev layers, <strong>Username</strong>-scoped saves (other usernames show as Neutral villages),{' '}
                    and <strong>Test Mode</strong> (right-click any empty buildable Continent tile to spawn a free,
                    instant Copper Age settlement; left-click switches owned towns only),{' '}
                    <strong>1×–3600×</strong> speed, <strong>Test Mode</strong> (free/instant), time jumps, resource
                    grants, <strong>Climate Event</strong> triggers, Colony spawning, <strong>+ Spawn Abandoned</strong>,
                    and <strong>Revive Village</strong>.
                  </p>
                </section>
                <p className="text-[11px] text-amber-300">
                  Desktop Note: Built for Desktop mouse controls (left/right-click menus &amp; wheel zoom).
                </p>
              </>
            )}
          </div>
        </div>
      ) : null}
    </dialog>
  );
}
