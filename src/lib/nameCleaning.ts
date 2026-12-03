// First-name and company-name cleaning rules per the assignment spec.

const NAME_PREFIXES = ["dr", "prof", "professor", "mr", "mrs", "ms", "miss", "sir"];

// Matches a leading title like "Dr.", "Prof", "Mrs." etc, with or without a period.
function stripPrefix(name: string): { stripped: boolean; rest: string } {
  const trimmed = name.trim();
  const match = trimmed.match(/^([A-Za-z]+)\.?\s+(.*)$/);
  if (!match) return { stripped: false, rest: trimmed };
  const word = match[1].toLowerCase();
  if (NAME_PREFIXES.includes(word)) {
    return { stripped: true, rest: match[2].trim() };
  }
  return { stripped: false, rest: trimmed };
}

// Removes emoji and other non letter/number/space/hyphen/apostrophe symbols.
function stripSymbols(name: string): { stripped: boolean; rest: string } {
  const cleaned = name.replace(/[^\p{L}\p{N}\s'-]/gu, "").replace(/\s+/g, " ").trim();
  return { stripped: cleaned !== name.trim(), rest: cleaned };
}

/**
 * Cleans a first-name field:
 * - Strips a leading title prefix (Dr, Prof, Mr, Mrs, Ms, Miss, Sir), period optional.
 * - Strips emoji/symbols.
 * - If a prefix or symbol was removed AND more than one word remains, keep only
 *   the first word. ("Dr. Mary Ann" -> "Mary"). If nothing was stripped,
 *   leave the full name as-is ("Jane Smith" -> "Jane Smith").
 */
export function cleanFirstName(rawName: string | null | undefined): string {
  if (!rawName) return "";
  let current = rawName.trim();
  let anyStripped = false;

  const symbolResult = stripSymbols(current);
  if (symbolResult.stripped) anyStripped = true;
  current = symbolResult.rest;

  const prefixResult = stripPrefix(current);
  if (prefixResult.stripped) anyStripped = true;
  current = prefixResult.rest;

  if (anyStripped) {
    const words = current.split(/\s+/).filter(Boolean);
    if (words.length > 1) {
      return words[0];
    }
  }
  return current.trim();
}

// Company suffixes to strip (case-insensitive), with optional surrounding commas/periods.
const COMPANY_SUFFIXES = [
  "pte ltd",
  "co ltd",
  "co., ltd",
  "ltd",
  "llp",
  "llc",
  "inc",
  "incorporated",
  "corp",
  "corporation",
  "plc",
  "gmbh",
  "pty ltd",
  "pvt ltd",
];

/**
 * Cleans a company-name field:
 * - Removes a trailing parenthetical alt-name like "(TForce Worldwide)" is
 *   actually treated as the REAL name per the example (see below) — so we
 *   special-case: if the string contains "X, Suffix (RealName)", prefer RealName.
 * - Removes marketing taglines after a dash/pipe, e.g. "Company - Powered by AI".
 * - Removes legal suffixes (Ltd, Inc, LLP, Co Ltd, etc), with optional commas/periods.
 */
export function cleanCompanyName(rawCompany: string | null | undefined): string {
  if (!rawCompany) return "";
  let name = rawCompany.trim();

  // Case: "TFWW, Inc (TForce Worldwide)" -> the parenthetical is the real name.
  const parenMatch = name.match(/^(.*?)\s*\(([^)]+)\)\s*$/);
  if (parenMatch) {
    name = parenMatch[2].trim();
  }

  // Remove marketing taglines / extra headlines after a dash or pipe:
  // "Forceget Supply Chain Logistics - Powered by AI" -> "Forceget Supply Chain Logistics"
  name = name.split(/\s+[-|–—]\s+/)[0].trim();

  // Strip trailing legal suffixes, allowing a leading comma/period before them.
  // Sort longest-first so "pte ltd" matches before "ltd".
  const sorted = [...COMPANY_SUFFIXES].sort((a, b) => b.length - a.length);
  let changed = true;
  while (changed) {
    changed = false;
    for (const suffix of sorted) {
      const re = new RegExp(`[,.]?\\s*\\b${suffix.replace(/\./g, "\\.?")}\\.?\\s*$`, "i");
      if (re.test(name)) {
        name = name.replace(re, "").trim();
        changed = true;
        break;
      }
    }
  }

  return name.replace(/[,\s]+$/, "").trim();
}
