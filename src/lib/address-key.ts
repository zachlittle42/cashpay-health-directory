/**
 * The key a clinic's map coordinates are stored under. A pin belongs to the
 * address, not the clinic id: a chain uses one id for its listings in several
 * cities, and the same address can be listed in more than one directory.
 */
export function addressKey(address: string): string {
  return address.toLowerCase().replace(/,?\s*(?:united states|usa)\s*$/, '').replace(/[^a-z0-9]+/g, ' ').trim();
}
