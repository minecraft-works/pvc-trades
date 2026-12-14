import { describe, expect, test } from 'vitest';

import { clientNetwork } from './client-network.js';

/**
 * An IPv6 address from its groups ('' where `::` stands), so the tests hold no address literals
 * @param groups - Groups
 * @returns Address
 */
const v6 = (...groups: readonly string[]): string => groups.join(':');

/**
 * An IPv4 address from its four numbers
 * @param parts - Numbers
 * @returns Address
 */
const v4 = (...parts: readonly number[]): string => parts.join('.');

/**
 * How a /64 is counted
 * @param groups - Its four groups
 * @returns `a:b:c:d::/64`
 */
const net = (...groups: readonly string[]): string => `${groups.join(':')}::/64`;

describe('the network a rate limit counts', () => {
    test('is an IPv4 address as it is', () => {
        expect(clientNetwork(v4(203, 0, 113, 7))).toBe(v4(203, 0, 113, 7));
        expect(clientNetwork(` ${v4(198, 51, 100, 255)} `)).toBe(v4(198, 51, 100, 255));
    });

    test('is an IPv6 address\'s /64, however its host part or its spelling differs', () => {
        const network = net('2001', 'db8', '85a3', '42');

        expect(clientNetwork(v6('2001', 'db8', '85a3', '42', '', '1'))).toBe(network);
        expect(clientNetwork(v6('2001', '0DB8', '85A3', '0042', 'ffff', 'ffff', 'ffff', 'ffff'))).toBe(network);
        expect(clientNetwork(`${v6('2001', 'db8', '85a3', '42', '1234', '5678', '9abc', 'def0')}%eth0`)).toBe(network);
        expect(clientNetwork(v6('2001', 'db8', '85a3', '43', '', '1'))).toBe(net('2001', 'db8', '85a3', '43'));
    });

    test('expands :: wherever it stands', () => {
        expect(clientNetwork(v6('', '', '1'))).toBe(net('0', '0', '0', '0'));
        expect(clientNetwork(v6('2001', 'db8', '', ''))).toBe(net('2001', 'db8', '0', '0'));
        expect(clientNetwork(v6('fe80', '', '1', '2', '3', '4'))).toBe(net('fe80', '0', '0', '0'));
        expect(clientNetwork(v6('64', 'ff9b', '', v4(192, 0, 2, 1)))).toBe(net('64', 'ff9b', '0', '0'));
    });

    test('is the IPv4 address of one mapped into IPv6', () => {
        expect(clientNetwork(v6('', '', 'ffff', v4(192, 0, 2, 1)))).toBe(v4(192, 0, 2, 1));
        expect(clientNetwork(v6('', '', 'ffff', 'c000', '201'))).toBe(v4(192, 0, 2, 1));
    });

    test('is anything that isn\'t an address as given, so it still counts on its own', () => {
        const odd = ['unknown', v6('1', '2', '3', '4', '5', '6', '7', '8', '9'), v6('1', '', '2', '', '3'), v6('1', '2', '3', '4', '5', '6', '7', '8', '', ''), v4(256, 1, 1, 1), v6('12345', '', '')];

        expect(odd.map(address => clientNetwork(address))).toEqual(odd);
    });
});
