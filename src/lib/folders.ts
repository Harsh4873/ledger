import type { Entry, Folder, Kind } from '../types';

/** Stands in for a folder that was deleted while entries still pointed at it. */
export const NO_FOLDER = 'none';

export const noFolder = (kind: Kind): Folder => ({
  id: NO_FOLDER, name: 'No folder', kind, color: '#8b8f8e', icon: 'folder', monthlyBudget: 0, order: 9999,
});

export const visibleFolders = (folders: readonly Folder[], kind: Kind, keep?: string) =>
  folders.filter((folder) => folder.kind === kind && (!folder.hidden || folder.id === keep));

/** Where something goes when nothing else decides it. */
export function fallbackFolder(folders: readonly Folder[], kind: Kind): string {
  const open = visibleFolders(folders, kind);
  const usual = kind === 'expense' ? 'f_shopping' : 'i_other';
  return open.find((folder) => folder.id === usual)?.id ?? open[open.length - 1]?.id ?? NO_FOLDER;
}

const CARD_WORDS = /^(?:(?:pos|debit|credit|card|check\s?card|purchase|recurring|visa|mastercard|ach|web|authorized|on|\d{2}\/\d{2}|\d{4})\s+)+(?=\S)/;
const RESELLER = /^(?:sq|tst|sp|pp|paypal|py|in|dd|ck|fsp|ext)\s*\*\s*/;

/**
 * The part of a name that stays the same between visits. Banks add store numbers, codes and
 * processor names: "SQ *BLUE DOOR CAFE 0042" and "Blue Door Cafe" are the same place.
 */
export function nameKey(raw: string): string {
  let text = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[’']/g, '').trim();
  text = text.replace(CARD_WORDS, '').replace(RESELLER, '');
  const star = text.indexOf('*');
  if (star > 2) text = text.slice(0, star);
  const words = text.replace(/&/g, ' and ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  const kept = words.filter((word, index) => index === 0 || !/\d/.test(word));
  return kept.join(' ') || text.trim();
}

const STATES = new Set('al ak az ar ca co ct dc de fl ga hi ia id il in ks ky la ma md me mi mn mo ms mt nc nd ne nh nj nm nv ny oh ok or pa ri sc sd tn tx ut va vt wa wi wv wy'.split(' '));
const CAPITALS = new Set('usa atm heb ups usps amc rei aaa ymca irs att tv id'.split(' '));
const SMALL = new Set('and of the at by for in on to'.split(' '));
const SHORT_NAMES = new Set('st rd dr mt jr sr ltd'.split(' '));

function wordCase(word: string, index: number, all: readonly string[]): string {
  const lower = word.toLowerCase();
  const letters = lower.replace(/[^a-z]/g, '');
  if ((index === all.length - 1 && index > 0 && STATES.has(letters)) || CAPITALS.has(letters)) return word;
  if (index > 0 && SMALL.has(lower)) return lower;
  if (letters.length <= 3 && !/[aeiouy]/.test(letters) && !SHORT_NAMES.has(letters)) return word;
  return lower
    .replace(/(^|[^\p{L}'’])(\p{L})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())
    .replace(/\bMc(\p{L})(?=\p{L}{2})/gu, (_, letter: string) => `Mc${letter.toUpperCase()}`);
}

/**
 * A bank's version of a name as someone would write it: "SQ *BLUE DOOR CAFE 0042" becomes "Blue Door Cafe".
 * It never changes which place the name counts as.
 */
export function tidyName(raw: string): string {
  const plain = raw.replace(/\s+/g, ' ').trim();
  // One of these words alone can be part of the name, as in "On the Corner" or "Web Shop".
  const bank = plain.match(new RegExp(CARD_WORDS.source, 'i'))?.[0] ?? '';
  let text = (/\s\S/.test(bank) || /^(?:pos|debit|check\s?card|purchase|recurring)\s/i.test(bank) ? plain.slice(bank.length) : plain).replace(new RegExp(RESELLER.source, 'i'), '');
  const star = text.indexOf('*');
  if (star > 2) text = text.slice(0, star);
  // Store numbers and codes, but not a number the name starts with, as in 7-Eleven.
  const first = text.match(/^[^\p{L}\p{N}]*[\p{L}\p{N}]+/u)?.[0] ?? '';
  text = first + text.slice(first.length).replace(/[^\p{L}\p{N}]*\p{L}*\p{N}[\p{L}\p{N}]*/gu, ' ');
  text = text.replace(/\s+/g, ' ').replace(/[\s\-#*,:/]+$/, '').trim();
  if (!/\p{Ll}/u.test(text) && (text.match(/\p{L}/gu)?.length ?? 0) >= 4) text = text.split(' ').map(wordCase).join(' ');
  return text && nameKey(text) === nameKey(plain) ? text : plain;
}

const RULES: Array<[Kind, string, RegExp]> = [
  ['expense', 'f_gas', /\b(?:gas|gasoline|fuel|shell|exxon|mobil|exxonmobil|chevron|texaco|bp|sunoco|valero|marathon|arco|conoco|phillips|citgo|speedway|circle k|quiktrip|racetrac|sheetz|wawa|buc ?ees|murphy usa|pilot travel)\b/],
  ['expense', 'f_groceries', /\b(?:grocer(?:y|ies|s)?|supermarket|supermercado|market|aldi|albertsons|costco|food lion|giant eagle|h ?e ?b|hy ?vee|instacart|kroger|lidl|meijer|publix|ralphs|safeway|sams club|sprouts|stop and shop|trader joes?|walmart|wal mart|wegmans|whole ?foods|winco)\b/],
  ['expense', 'f_restaurants', /\b(?:restaurant|cafe|coffee|espresso|starbucks|dunkin|pizza|pizzeria|dominos|chipotle|tacos?|taqueria|burgers?|mcdonalds|wendys|chick fil a|panera|sushi|ramen|noodles?|bistro|grill|kitchen|diner|bakery|deli|bbq|curry|boba|creamery|doordash|uber ?eats|grubhub|dining|lunch|dinner|breakfast|brunch)\b/],
  ['expense', 'f_services', /\b(?:spotify|netflix|hulu|disney plus|youtube|icloud|apple com|google one|google storage|microsoft|adobe|dropbox|audible|patreon|prime video|subscription|membership|phone|wireless|verizon|t ?mobile|at and t|att|storage plan)\b/],
  ['expense', 'f_housing', /\b(?:rent|apartments?|lease|mortgage|electric(?:ity)?|power|energy|utilit(?:y|ies)|water|sewer|internet|broadband|comcast|xfinity|spectrum)\b/],
  ['expense', 'f_travel', /\b(?:uber|lyft|taxi|airlines?|airways|flights?|hotel|motel|airbnb|vrbo|expedia|amtrak|greyhound|train|bus|parking|toll|transit|metro|rental car|car rental)\b/],
  ['expense', 'f_health', /\b(?:gym|fitness|pharmacy|cvs|walgreens|rite aid|clinic|doctor|dental|dentist|medical|hospital|optical|vision|therapy|vitamins?)\b/],
  ['expense', 'f_school', /\b(?:tuition|bookstore|university|college|textbooks?|course|exam|student)\b/],
  ['expense', 'f_sports', /\b(?:cinema|theat(?:er|re)|movies?|tickets?|concert|bowling|museum|steam|playstation|xbox|nintendo|games?|tennis|badminton|golf|sports?)\b/],
  ['expense', 'f_shopping', /\b(?:amazon|amzn|target|best buy|ikea|home depot|lowes|etsy|ebay|tj ?maxx|marshalls|clothing|shoes|hardware)\b/],
  ['income', 'i_cashback', /\b(?:cash ?back|refund(?:ed)?|return|reward|rebate|reimbursement)\b/],
  ['income', 'i_studies', /\b(?:study|studies|participant|survey|focus group)\b/],
  ['income', 'i_scholarships', /\b(?:scholarship|fellowship|grant|financial aid|award)\b/],
  ['income', 'i_assistantship', /\b(?:stipend|assistantship)\b/],
  ['income', 'i_internship', /\b(?:intern(?:ship)?|payroll|salary|wages|paycheck|direct dep(?:osit)?)\b/],
  ['income', 'i_other', /\b(?:interest|dividend|gift)\b/],
];

export interface FolderGuess {
  folderId: string;
  /** `past`: where the last entry with this name went. `words`: a word in the name. `none`: nothing matched. */
  why: 'past' | 'words' | 'none';
}

export type FolderGuesser = (name: string, kind: Kind) => FolderGuess;

/** Suggest a folder: the one used last time for the same place, then a word in the name. */
export function makeFolderGuesser(entries: readonly Entry[], folders: readonly Folder[]): FolderGuesser {
  const open = new Set(folders.filter((folder) => !folder.hidden).map((folder) => `${folder.kind}:${folder.id}`));
  const past = new Map<string, { folderId: string; date: string; at: number }>();
  for (const entry of entries) {
    if (!open.has(`${entry.kind}:${entry.folderId}`)) continue;
    const key = `${entry.kind}:${nameKey(entry.merchant)}`;
    const known = past.get(key);
    if (!known || entry.date > known.date || (entry.date === known.date && entry.createdAtMs > known.at)) {
      past.set(key, { folderId: entry.folderId, date: entry.date, at: entry.createdAtMs });
    }
  }
  const pastKeys = [...past.keys()];

  return (name, kind) => {
    const key = nameKey(name);
    const byWord = RULES.find(([ruleKind, folderId, pattern]) =>
      ruleKind === kind && open.has(`${kind}:${folderId}`) && pattern.test(key));
    if (key) {
      const exact = past.get(`${kind}:${key}`);
      if (exact) return { folderId: exact.folderId, why: 'past' };
      // "Costco Gas" is fuel even when "Costco" has always been groceries.
      if (byWord?.[1] === 'f_gas') return { folderId: 'f_gas', why: 'words' };
      const words = key.split(' ');
      for (let count = words.length - 1; count > 0; count -= 1) {
        const shorter = words.slice(0, count).join(' ');
        const hit = shorter.length >= 4 ? past.get(`${kind}:${shorter}`) : undefined;
        if (hit) return { folderId: hit.folderId, why: 'past' };
      }
      if (key.length >= 4) {
        const longer = pastKeys.filter((other) => other.startsWith(`${kind}:${key} `)).map((other) => past.get(other)!.folderId);
        if (longer.length > 0 && longer.every((id) => id === longer[0])) return { folderId: longer[0], why: 'past' };
      }
    }
    if (byWord) return { folderId: byWord[1], why: 'words' };
    return { folderId: fallbackFolder(folders, kind), why: 'none' };
  };
}

/** Names used before, newest first, for suggestions while typing. */
export function pastNames(entries: readonly Entry[], kind?: Kind, limit = 300): string[] {
  const seen = new Map<string, string>();
  const sorted = [...entries].sort((a, b) => b.date.localeCompare(a.date) || b.createdAtMs - a.createdAtMs);
  for (const entry of sorted) {
    if ((kind && entry.kind !== kind) || !entry.merchant) continue;
    const key = nameKey(entry.merchant);
    if (!seen.has(key)) seen.set(key, entry.merchant);
    if (seen.size >= limit) break;
  }
  return [...seen.values()];
}
