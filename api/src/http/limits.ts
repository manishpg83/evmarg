// The rate limits of the contract, counted in memory (FC-12).
import { isIPv6 } from 'node:net';

const windowMs = 60_000;

/**
 * Who a request is counted for: an IPv4 address in full, an IPv6 address by its /64 network,
 * because one home or phone usually has a whole /64.
 */
export function clientOf(address: string): string {
  const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address)?.[1];
  if (mapped !== undefined) return mapped;
  if (!isIPv6(address)) return address;
  const [left = '', right] = address.split('::');
  const groups = left === '' ? [] : left.split(':');
  if (right !== undefined) {
    const after = right === '' ? [] : right.split(':');
    // An IPv4 address at the end takes the place of two groups.
    const length = after.length + (right.includes('.') ? 1 : 0);
    groups.push(...Array<string>(8 - groups.length - length).fill('0'), ...after);
  }
  return groups
    .slice(0, 4)
    .map((group) => parseInt(group, 16).toString(16))
    .join(':');
}

interface Counted {
  /** When each request of the last minute came. */
  times: number[];
  blockedUntil: number;
}

/**
 * At most max requests in any 60 seconds. The one after that starts a block of 60 seconds, which
 * refused requests do not extend. Returns 0, or the whole seconds to wait.
 */
export function createLimit(
  max: number,
  now: () => number = () => performance.now(),
): (client: string) => number {
  const clients = new Map<string, Counted>();
  let cleanedAt = now();

  return (client) => {
    const at = now();
    if (at - cleanedAt >= windowMs) {
      cleanedAt = at;
      for (const [key, { times, blockedUntil }] of clients) {
        if (blockedUntil <= at && (times.at(-1) ?? 0) <= at - windowMs) clients.delete(key);
      }
    }
    let held = clients.get(client);
    if (!held) {
      held = { times: [], blockedUntil: 0 };
      clients.set(client, held);
    }
    if (held.blockedUntil > at) return Math.ceil((held.blockedUntil - at) / 1000);
    const firstRecent = held.times.findIndex((time) => time > at - windowMs);
    held.times.splice(0, firstRecent < 0 ? held.times.length : firstRecent);
    if (held.times.length >= max) {
      held.times = [];
      held.blockedUntil = at + windowMs;
      return windowMs / 1000;
    }
    held.times.push(at);
    return 0;
  };
}
