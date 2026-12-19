/**
 * Who a budget counts, for the limits that are per address (the replay
 * shelf's uploads, the lobby's match starts): the address as seen, and for
 * IPv6 its /64, since one subscriber is routinely handed a whole /64 and
 * would otherwise have a fresh budget per address.
 */
export function budgetAddress(ip: string): string {
  if (!ip.includes(':') || ip.includes('.')) return ip;
  const halves = ip.toLowerCase().split('::');
  if (halves.length > 2) return ip;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves[1] ? halves[1].split(':') : [];
  const groups =
    halves.length === 2
      ? [...head, ...Array(8 - head.length - tail.length).fill('0'), ...tail]
      : head;
  if (groups.length !== 8) return ip;
  return `${groups
    .slice(0, 4)
    .map(g => g.replace(/^0+(?=.)/, ''))
    .join(':')}::/64`;
}
