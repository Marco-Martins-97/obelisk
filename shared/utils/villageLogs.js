/**
 * Pure, isomorphic Village Activity Log categorization & normalization helpers.
 *
 * Keeps log storage capped at `MAX_VILLAGE_LOGS` (100) while remaining 100%
 * backwards-compatible with legacy plain-string log entries.
 */

export const MAX_VILLAGE_LOGS = 100;

/** Ordered filter tabs for `VillageLogModal`. */
export const LOG_CATEGORIES = Object.freeze([
  Object.freeze({ id: 'all', label: 'All' }),
  Object.freeze({ id: 'war', label: 'War & Spy' }),
  Object.freeze({ id: 'economy', label: 'Economy & Craft' }),
  Object.freeze({ id: 'build', label: 'Build & Tech' }),
  Object.freeze({ id: 'survival', label: 'Survival & World' }),
]);

/**
 * Classifies a Village Log message into one of the 4 domain categories.
 *
 * @param {string} text - Raw log message text.
 * @returns {'war' | 'economy' | 'build' | 'survival'}
 */
export function classifyLogCategory(text) {
  const s = String(text ?? '').toLowerCase();

  if (
    /attack|conquer|spy|spies|scouted|raid|obelisk|bandit|support|loyalty|siege|victory|defeat|repelled|intercepted|ambushed|slew|wolf|bear|garrison|war /.test(
      s,
    )
  ) {
    return 'war';
  }

  if (
    /starv|famine|spoil|rat|dehydration|shortage|abandon|revive|healthy|climate|drought|blizzard|heatwave|monsoon|wildfire|locust|frost|storm|cold snap|durability/.test(
      s,
    )
  ) {
    return 'survival';
  }

  if (
    /built|build|construct|upgrade|repair|demolish|research|tech|blueprint|capital|wall|prospect|coloniz|decrypt|discovered|settled|settlement|founded/.test(
      s,
    )
  ) {
    return 'build';
  }

  return 'economy';
}

/**
 * Normalizes a single string or structured log entry into `{ id, text, category, ts }`.
 *
 * @param {string | { id?: string, text?: string, category?: string, ts?: number }} entry
 * @param {number} [ts=0] - Fallback timestamp when the entry is a plain string.
 * @param {number} [idx=0] - Stable fallback index for id generation.
 * @returns {{ id: string, text: string, category: 'war' | 'economy' | 'build' | 'survival', ts: number }}
 */
export function normalizeLogEntry(entry, ts = 0, idx = 0) {
  if (entry && typeof entry === 'object' && typeof entry.text === 'string') {
    const validCat = ['war', 'economy', 'build', 'survival'].includes(entry.category)
      ? entry.category
      : classifyLogCategory(entry.text);
    const safeTs = Number.isFinite(entry.ts) ? entry.ts : ts;
    return {
      id: entry.id ?? `log-${safeTs}-${idx}-${entry.text.slice(0, 12)}`,
      text: entry.text,
      category: validCat,
      ts: safeTs,
    };
  }
  const text = String(entry ?? '');
  return {
    id: `log-${ts}-${idx}-${text.slice(0, 12)}`,
    text,
    category: classifyLogCategory(text),
    ts,
  };
}

/**
 * Normalizes an entire Village Log array and caps length to `maxLogs` (`MAX_VILLAGE_LOGS` = 100).
 *
 * @param {Array<string | object>} [logs=[]]
 * @param {number} [nowMs=0]
 * @param {number} [maxLogs=MAX_VILLAGE_LOGS]
 * @returns {Array<{ id: string, text: string, category: 'war' | 'economy' | 'build' | 'survival', ts: number }>}
 */
export function normalizeVillageLogs(logs = [], nowMs = 0, maxLogs = MAX_VILLAGE_LOGS) {
  if (!Array.isArray(logs)) return [];
  return logs.slice(0, maxLogs).map((entry, idx) => normalizeLogEntry(entry, nowMs, idx));
}
