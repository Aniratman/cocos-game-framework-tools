import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { expect, it } from 'vitest';

import { discoverCocosAssetPaths } from '../../src/asset/CocosAssetPaths';
import { generateAssetRouteTypes, validateAssetRoutes } from '../../src/config/AssetRouteTables';

it('uses the nearest named bundle and validates the exported UiRoute prefab', async () => {
    const root = await mkdtemp(join(tmpdir(), 'cocos-asset-paths-'));
    try {
        const bundle = join(root, 'assets', 'folder');
        const nested = join(bundle, 'nested');
        await mkdir(nested, { recursive: true });
        await writeFile(bundle + '.meta', '{"userData":{"isBundle":true,"bundleName":"ui"}}');
        await writeFile(nested + '.meta', '{"userData":{"isBundle":true,"bundleName":"sound"}}');
        await writeFile(join(bundle, 'Inventory.prefab'), '');
        await writeFile(join(nested, 'Click.wav'), '');
        const assets = await discoverCocosAssetPaths(root);
        expect(assets).toEqual({
            prefabs: [{ bundle: 'ui', path: 'Inventory' }],
            audio: [{ bundle: 'sound', path: 'Click' }],
        });
        const route = { key: 'inventory', bundle: 'ui', prefab: 'Inventory', allowDuplicate: true };
        const table = {
            tableKey: 'game.ui.UiRoute',
            schema: { key: 'string', bundle: 'string', prefab: 'string', allowDuplicate: 'bool' },
            rows: [route],
        };
        const audio = {
            tableKey: 'game.audio.AudioRoute',
            schema: {
                cueId: 'string',
                bundle: 'string',
                path: 'string',
                maxConcurrent: 'number',
                volumeGroup: 'string',
            },
            rows: [
                {
                    cueId: 'click',
                    bundle: 'sound',
                    path: 'Click',
                    maxConcurrent: 1,
                    volumeGroup: 'sfx',
                },
            ],
        };
        expect(() => validateAssetRoutes([table, audio], assets)).not.toThrow();
        expect(() =>
            validateAssetRoutes(
                [
                    {
                        ...audio,
                        rows: [
                            {
                                cueId: 'click',
                                bundle: 'ui',
                                path: 'Inventory',
                                maxConcurrent: 1,
                                volumeGroup: 'sfx',
                            },
                        ],
                    },
                ],
                assets,
            ),
        ).toThrow('game.audio.AudioRoute [click] field path: unknown ui/Inventory');
        expect(() =>
            validateAssetRoutes([{ ...table, rows: [{ ...route, prefab: 'Missing' }] }], assets),
        ).toThrow('game.ui.UiRoute [inventory] field prefab: unknown ui/Missing');
    } finally {
        await rm(root, { recursive: true, force: true });
    }
});

it('validates each feature route table and exposes its own route keys', () => {
    const schema = { key: 'string', bundle: 'string', prefab: 'string', allowDuplicate: 'bool' };
    const tables = [
        {
            tableKey: 'arpg.ui.UiRoute',
            schema,
            rows: [
                { key: 'inventory', bundle: 'arpg-ui', prefab: 'Inventory', allowDuplicate: false },
            ],
        },
        {
            tableKey: 'idle.ui.UiRoute',
            schema,
            rows: [
                { key: 'workshop', bundle: 'idle-ui', prefab: 'Workshop', allowDuplicate: false },
            ],
        },
    ];
    const assets = {
        prefabs: [
            { bundle: 'arpg-ui', path: 'Inventory' },
            { bundle: 'idle-ui', path: 'Workshop' },
        ],
        audio: [],
    };
    expect(() => validateAssetRoutes(tables, assets)).not.toThrow();
    expect(generateAssetRouteTypes(tables)[0]?.content).toContain('"idle.ui.UiRoute": "workshop"');
    expect(() =>
        validateAssetRoutes(tables, { ...assets, prefabs: assets.prefabs.slice(0, 1) }),
    ).toThrow('idle.ui.UiRoute [workshop] field prefab');
});
