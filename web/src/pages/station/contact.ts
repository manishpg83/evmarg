// The API sends contacts as they were typed into the sheet. Only a checked value becomes a link.

/** "tel:18000000001" for "1800 000 0001". Null when it is anything but one phone number. */
export function phoneLink(printed: string): string | null {
  const phone = printed.trim();
  if (!/^\+?[\d\s().-]+$/.test(phone)) return null;
  const digits = phone.replace(/\D/g, '');
  // Short customer lines have 3 digits or more, and no number has more than 15.
  if (digits.length < 3 || digits.length > 15) return null;
  return `tel:${phone.startsWith('+') ? '+' : ''}${digits}`;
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
  return { href: url.href, shown: url.href.replace(/^https?:\/\//, '').replace(/\/$/, '') };
}
