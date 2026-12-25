import { describe, expect, test } from 'vitest';

import { withoutReportedAtPlayerShops } from './reported-shop-places.js';

const player = (location: string, world = 'World') => ({ location, world, shopOwner: '5thGearDrifting', recipes: [] });
const mapper = (location: string) => ({ location, shopName: 'Bimbus', shopOwner: 'Server Admins', world: 'World', recipes: [] });
const reported = (location: string, world = 'World') => ({ location, world, shopName: 'Megatron', shopOwner: 'Server Admins', recipes: [], reportedAt: 1 });

describe('withoutReportedAtPlayerShops', () => {
    test('leaves out a reported shop within a block (two in height) of a player shop, and keeps the others', () => {
        const shops = [
            player('-355.0, 99.0, 54.0'),
            mapper('-187.0, 109.0, 122.0'),
            reported('-356, 101, 55'),
            reported('800, 99, 54'),
            reported('-355, 99, 54', 'World_nether'),
        ];

        expect(withoutReportedAtPlayerShops(shops).map(shop => `${shop.location} ${shop.world}`)).toEqual([
            '-355.0, 99.0, 54.0 World',
            '-187.0, 109.0, 122.0 World',
            '800, 99, 54 World',
            '-355, 99, 54 World_nether',
        ]);
    });

    test('a mapper shop is no player shop, and a reported shop two blocks away stays', () => {
        const shops = [mapper('10, 64, 10'), reported('10, 64, 10'), player('20, 64, 20'), reported('22, 64, 20')];

        expect(withoutReportedAtPlayerShops(shops)).toHaveLength(4);
    });

    test('without reported shops the list is kept as it is', () => {
        const shops = [player('1, 2, 3'), mapper('1, 2, 3')];

        expect(withoutReportedAtPlayerShops(shops)).toEqual(shops);
    });
});
