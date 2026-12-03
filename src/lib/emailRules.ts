// Email validation, personal-mailbox detection, and domain matching.

const EMAIL_REGEX = /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

export const PERSONAL_EMAIL_DOMAINS = new Set([
  "gmail.com",
  "googlemail.com",
  "yahoo.com",
  "ymail.com",
  "hotmail.com",
  "outlook.com",
  "live.com",
  "msn.com",
  "icloud.com",
  "me.com",
  "aol.com",
  "protonmail.com",
  "proton.me",
]);

export function isBlank(email: string | null | undefined): boolean {
  return !email || email.trim().length === 0;
}

export function isMalformed(email: string): boolean {
  return !EMAIL_REGEX.test(email.trim());
}

export function getEmailDomain(email: string): string {
  return email.trim().toLowerCase().split("@")[1] ?? "";
}

export function isPersonalEmail(email: string): boolean {
  return PERSONAL_EMAIL_DOMAINS.has(getEmailDomain(email));
}

// Strip common prefixes (www), split on dots, drop the TLD, keep the
// "registrable" root label(s) so acme.com / acme.io / acme.co.uk all normalize
// to roughly the same root for comparison.
function normalizeDomainRoot(domain: string): string {
  const parts = domain.toLowerCase().replace(/^www\./, "").split(".").filter(Boolean);
  if (parts.length <= 2) return parts[0] ?? "";
  // handle common two-part TLDs like co.uk, com.au
  const twoPartTlds = new Set(["co.uk", "com.au", "co.in", "com.br", "co.nz"]);
  const lastTwo = parts.slice(-2).join(".");
  if (twoPartTlds.has(lastTwo)) {
    return parts[parts.length - 3] ?? parts[0];
  }
  return parts[parts.length - 2];
}

/**
 * Checks whether an email's domain "belongs" to the company, allowing
 * reasonable TLD variations (acme.com vs acme.io), per the assignment spec.
 *
 * Exception: if the email domain is itself a personal-mailbox domain, this
 * check is skipped upstream (personal email rule applies instead, and if the
 * declared company domain IS that personal provider, the lead is kept).
 */
export function domainMatchesCompany(emailDomain: string, companyDomain: string | null | undefined): boolean {
  if (!companyDomain) return false; // no company domain to compare against -> can't confirm match
  const emailRoot = normalizeDomainRoot(emailDomain);
  const companyRoot = normalizeDomainRoot(companyDomain);
  if (!emailRoot || !companyRoot) return false;
  if (emailRoot === companyRoot) return true;
  // fuzzy: one contains the other (handles "acme" vs "acmecorp"-style minor variation)
  if (emailRoot.length >= 4 && companyRoot.length >= 4) {
    return emailRoot.includes(companyRoot) || companyRoot.includes(emailRoot);
  }
  return false;
}

export interface PersonalEmailCheckResult {
  drop: boolean;
  reason?: string;
}

/**
 * Implements the table from the spec:
 *  jane@gmail.com  + acme.com  -> Drop (personal email, company domain differs)
 *  jane@gmail.com  + gmail.com -> Keep (company genuinely uses gmail as its domain)
 *  lee@otherco.com + acme.com  -> Drop (domain mismatch)
 *  pat@acme.io     + acme.com  -> Keep (TLD variation)
 *  john@acme.com   + acme.com  -> Keep
 */
export function evaluatePostFitEmail(
  email: string,
  companyDomain: string | null | undefined
): { drop: boolean; reason: "personal_email" | "domain_mismatch" | null } {
  const emailDomain = getEmailDomain(email);
  const personal = PERSONAL_EMAIL_DOMAINS.has(emailDomain);
  const companyIsSameAsPersonalProvider =
    companyDomain != null && normalizeDomainRoot(companyDomain) === normalizeDomainRoot(emailDomain);

  if (personal) {
    // exception: company domain IS the same personal provider domain -> keep
    if (companyIsSameAsPersonalProvider) return { drop: false, reason: null };
    return { drop: true, reason: "personal_email" };
  }

  // not a personal provider -> must match the company domain (with TLD leniency)
  if (!domainMatchesCompany(emailDomain, companyDomain)) {
    return { drop: true, reason: "domain_mismatch" };
  }
  return { drop: false, reason: null };
}
