import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { expect, it } from 'vitest';

import { checkBundleBudget } from '../../src/bundle/BundleBudget';
import { collectMiniGameInventory } from '../../src/bundle/MiniGameInventory';

it('uses declared subpackage roots and identifies identical assets across bundles', async () => {
    const root = await mkdtemp(join(tmpdir(), 'mini-game-'));
    try {
        const manifest = JSON.stringify({
            subPackages: [{ name: 'level', root: 'subpackages/level' }],
        });
        for (const [path, contents] of Object.entries({
            'game.json': manifest,
            'assets/main/native/image.png': 'image',
            'assets/other/native/renamed.png': 'image',
            'assets/other/native/different.png': 'other',
            'subpackages/level/index.js': 'level',
        })) {
            const file = join(root, path);
            await mkdir(dirname(file), { recursive: true });
            await writeFile(file, contents);
        }

        const inventory = await collectMiniGameInventory(root);
        expect(inventory.main).toBe(Buffer.byteLength(manifest) + 15);
        expect(inventory.subpackages).toEqual(new Map([['level', 5]]));
        expect(inventory.duplicates).toEqual([
            'assets/main/native/image.png, assets/other/native/renamed.png',
        ]);
        expect(
            checkBundleBudget(inventory, { main: 1000, subpackage: 4, total: 10 }).issues.map(
                (issue) => issue.code,
            ),
        ).toEqual(['subpackage-over-budget', 'total-package-over-budget', 'duplicate-asset']);
    } finally {
        await rm(root, { recursive: true });
    }
});
