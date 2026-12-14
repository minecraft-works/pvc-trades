/**
 * The network a request comes from, as the per-address rate limits count it
 * (ADR-045 section 7): an IPv4 address as it is, an IPv6 address by its /64.
 * One IPv6 host usually holds a whole /64 and can take a new address from it
 * for every request, so counting full IPv6 addresses would let it rotate
 * around any limit.
 *
 * @module workers/sync/client-network
 */

/** Groups of an IPv6 address that name its /64 */
const PREFIX_GROUPS = 4;

const IPV4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/u;

const HEX_GROUP = /^[\da-f]{1,4}$/u;

/**
 * The groups of one side of an IPv6 address's `::`, an IPv4 address at its end as two groups
 * @param half - e.g. `2001:db8` or `ffff:192.0.2.1`
 * @returns Its groups as hex text
 */
function halfGroups(half: string): readonly string[] {
    if (half === '') { return []; }
    const groups = half.split(':');
    const tail = groups.at(-1) ?? '';
    if (!IPV4.test(tail)) { return groups; }
    const [a = 0, b = 0, c = 0, d = 0] = tail.split('.').map(Number);
    return [...groups.slice(0, -1), ((a << 8) | b).toString(16), ((c << 8) | d).toString(16)];
}

/**
 * The eight groups of an IPv6 address
 * @param address - Lowercase address without a zone, e.g. `2001:db8::1` or `::ffff:192.0.2.1`
 * @returns Its groups as numbers, or undefined when it isn't one
 */
function ipv6Groups(address: string): readonly number[] | undefined {
    const halves = address.split('::');
    if (halves.length > 2) { return undefined; }
    const [head = [], rest = []] = halves.map(half => halfGroups(half));
    if (![...head, ...rest].every(group => HEX_GROUP.test(group))) { return undefined; }
    const missing = 8 - head.length - rest.length;
    const compressed = halves.length === 2;
    if (compressed ? missing < 1 : missing !== 0) { return undefined; }
    const zeros = Array.from({ length: compressed ? missing : 0 }, () => '0');
    return [...head, ...zeros, ...rest].map(group => Number.parseInt(group, 16));
}

/**
 * The network a rate limit counts for a client address (`CF-Connecting-IP`)
 * @param address - The client's address
 * @returns An IPv4 address as it is (also one mapped into IPv6), an IPv6 address's /64
 * as `2001:db8:0:1::/64`, and anything else as given (lowercase)
 */
export function clientNetwork(address: string): string {
    const lower = address.trim().toLowerCase();
    if (IPV4.test(lower)) { return lower; }
    const zone = lower.indexOf('%');
    const groups = ipv6Groups(zone === -1 ? lower : lower.slice(0, zone));
    if (!groups) { return lower; }
    const mapped = groups.slice(0, 5).every(group => group === 0) && groups[5] === 0xFF_FF;
    if (mapped) { return [groups[6] ?? 0, groups[7] ?? 0].flatMap(group => [group >> 8, group & 0xFF]).join('.'); }
    return `${groups.slice(0, PREFIX_GROUPS).map(group => group.toString(16)).join(':')}::/64`;
}
