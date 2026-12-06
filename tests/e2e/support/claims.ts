/**
 * Claims withdrawn from the product's surfaces (`docs/SECURITY_MODEL.md` § 8.3).
 *
 * Shared by every spec that asserts a surface makes none of them. Asserted **absent**,
 * which is the only way a truth correction stays corrected: a badge nobody is looking for
 * is a badge somebody pastes back in from the artwork.
 */
export const WITHDRAWN_BADGES: readonly string[] = [
  "SOC 2 Type II",
  "SOC 2",
  "ISO 27001",
  "SSO / SAML",
];
