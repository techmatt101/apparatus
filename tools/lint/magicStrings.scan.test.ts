import { describe, expect, it } from 'vitest';
import { findMagicStrings } from './magicStrings.scan.ts';

describe('the magic string scanner', () => {
    const planted = (source : string) => findMagicStrings(source).map((each) => [each.kind, each.value, each.against]);

    it('finds a union of string literals in a type, and a single one, as a type', () => {
        expect(planted([
            "export type HoldKind = 'still' | 'carried';",
            'interface Card {',
            "    kind : 'card';",
            "    peek? : 'eyes' | 'head' | null;",
            '}',
            "type Tagged = { kind : 'a' } | { kind : 'b'; size : number };",
            "const favour : FavourDefinition<'overlay'> = make();",
            "let face : Face | 'none' = 'none';",
        ].join('\n'))).toEqual([
            ['union', 'still | carried', ''],
            ['literal-type', 'card', ''],
            ['union', 'eyes | head', ''],
            ['literal-type', 'a', ''],
            ['literal-type', 'b', ''],
            ['literal-type', 'overlay', ''],
            ['literal-type', 'none', ''],
        ]);
    });

    it('finds strings compared and switched on, either way round', () => {
        expect(planted([
            "if (this.phase === 'intro') go();",
            "if ('won' !== game.result) stop();",
            "switch (side) { case 'top': break; }",
        ].join('\n'))).toEqual([
            ['compared', 'intro', 'this.phase'],
            ['compared', 'won', 'game.result'],
            ['case', 'top', ''],
        ]);
    });

    it('finds analytics events, entity types and saved parts written out', () => {
        expect(planted([
            "world.ports.track('auntie_caught', { cakes: '3' });",
            "const shop = spawnCharacter('Shopkeeper', texture, at);",
            "const bomb = spawnPart('Cherry Bomb', texture, 9);",
            "const box = new Entity('Hiding Box', at, size);",
            "readonly saveAs = 'auntie';",
        ].join('\n'))).toEqual([
            ['named', 'auntie_caught', 'track'],
            ['named', 'Shopkeeper', 'spawnCharacter'],
            ['named', 'Cherry Bomb', 'spawnPart'],
            ['named', 'Hiding Box', 'new Entity'],
            ['save-as', 'auntie', 'saveAs'],
        ]);
    });

    it('lets members, words, ternaries, comments and imports through', () => {
        expect(planted([
            "import { Face } from '@contract/kinds/characters';",
            '// if (phase === \'intro\') is how it used to be',
            "const line = `Bubu says ${isHappy ? 'yay' : 'boo'}`;",
            "ctx.fillStyle = isLit ? GOLD : '#ffffff';",
            "toast('Nom nom!');",
            'if (this.phase === Phase.INTRO) world.ports.track(AnalyticsEvent.AUNTIE_CAUGHT);',
            'const shop = spawnCharacter(EntityType.SHOPKEEPER, texture, at);',
        ].join('\n'))).toEqual([]);
    });

    it("tells a type's own property names (in Pick or Omit) and typeof checks from names, for the exceptions", () => {
        expect(planted([
            "type Ports = Pick<GamePorts, 'toast' | 'track'>;",
            "if (typeof value === 'string') read(value);",
        ].join('\n'))).toEqual([
            ['union', 'toast | track', 'Pick'],
            ['compared', 'string', 'typeof value'],
        ]);
    });
});
