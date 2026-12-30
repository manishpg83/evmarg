// The API sends contacts as they were typed into the sheet. Only a checked value becomes a link.

/**
 * "tel:18000000001" for "1800 000 0001". Null when it is anything but one phone number. The steps are
 * those of "phone" in api-contract.yaml.
 */
export function phoneLink(printed: string): string | null {
  const phone = printed.trim();
  // Any kind of space, but no line break: two lines are two numbers.
  if (!/^\+?[\d\p{Zs}().-]+$/u.test(phone)) return null;
  const international = phone.startsWith('+');
  // The 0 in "+91 (0)79" is dialled only inside the country. With +91 the call would not connect.
  const dialled = international ? phone.replace(/\(\p{Zs}*0\p{Zs}*\)/gu, '') : phone;
  let digits = dialled.replace(/\D/g, '');
  // The same 0, printed as "+91 (079)" or "+91 079". No Indian number has a 0 after +91.
  if (international) digits = digits.replace(/^910/, '91');
  // Short customer lines have 3 digits or more, and no number has more than 15.
  if (digits.length < 3 || digits.length > 15) return null;
  return `tel:${international ? '+' : ''}${digits}`;
}

/** The link, and the address to show without its scheme. Null when it is not a web address. */
export function webLink(address: string): { href: string; shown: string } | null {
  let url: URL;
  try {
    url = new URL(address);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  // "https://known.example@other.example" opens the second name, so it could mislead.
  if (url.username || url.password) return null;
  const shown = url.href.replace(/^https?:\/\//, '');
  // Some servers answer "/ev" and "/ev/" differently, so only the "/" of a bare name is left out.
  const bare = url.pathname === '/' && !url.search && !url.hash;
  return { href: url.href, shown: bare ? shown.replace(/\/$/, '') : shown };
}
