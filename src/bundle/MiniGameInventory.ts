import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, posix, relative } from 'node:path';

import type { BundleInventory } from './BundleBudget.js';

interface Subpackage {
    readonly name: string;
    readonly root: string;
}

function readSubpackages(manifest: unknown): readonly Subpackage[] {
    if (typeof manifest !== 'object' || manifest === null) {
        throw new Error('Invalid game.json manifest');
    }
    const declarations: unknown =
        'subpackages' in manifest
            ? manifest.subpackages
            : 'subPackages' in manifest
              ? manifest.subPackages
              : [];
    if (!Array.isArray(declarations)) {
        throw new Error('Invalid game.json subpackage declarations');
    }
    const packages = declarations.map((entry: unknown): Subpackage => {
        if (
            typeof entry !== 'object' ||
            entry === null ||
            !('root' in entry) ||
            typeof entry.root !== 'string' ||
            entry.root.includes('\\') ||
            entry.root.includes(':') ||
            posix.isAbsolute(entry.root)
        ) {
            throw new Error('Invalid game.json subpackage root');
        }
        const root = posix.normalize(entry.root).replace(/\/$/, '');
        if (root === '.' || root === '..' || root.startsWith('../') || root === '') {
            throw new Error('Invalid game.json subpackage root');
        }
        const name =
            'name' in entry && typeof entry.name === 'string' ? entry.name : posix.basename(root);
        return { name, root };
    });
    for (const [index, item] of packages.entries()) {
        if (
            packages
                .slice(index + 1)
                .some(
                    ({ name, root }) =>
                        name === item.name ||
                        root === item.root ||
                        root.startsWith(item.root + '/') ||
                        item.root.startsWith(root + '/'),
                )
        ) {
            throw new Error('Overlapping or duplicate game.json subpackages');
        }
    }
    return packages;
}

async function readDigest(path: string): Promise<string> {
    const hash = createHash('sha256');
    for await (const chunk of createReadStream(path)) {
        hash.update(chunk);
    }
    return hash.digest('hex');
}

export async function collectMiniGameInventory(buildRoot: string): Promise<BundleInventory> {
    const manifest: unknown = JSON.parse(await readFile(join(buildRoot, 'game.json'), 'utf8'));
    const packages = readSubpackages(manifest);
    const subpackages = new Map(packages.map(({ name }) => [name, 0]));
    for (const item of packages) {
        if (!(await stat(join(buildRoot, item.root))).isDirectory()) {
            throw new Error(`Subpackage directory missing: ${item.root}`);
        }
    }
    const assetFiles = new Map<number, { path: string; bundle: string }[]>();
    let main = 0;
    const visit = async (directory: string): Promise<void> => {
        for (const entry of await readdir(directory, { withFileTypes: true })) {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) {
                await visit(path);
            } else if (entry.isFile()) {
                const relativePath = relative(buildRoot, path).replaceAll('\\', '/');
                const size = (await stat(path)).size;
                const item = packages.find(({ root }) => relativePath.startsWith(root + '/'));
                if (item === undefined) {
                    main += size;
                } else {
                    subpackages.set(item.name, (subpackages.get(item.name) ?? 0) + size);
                }
                const assetBundle = /^(?:assets|remote)\/([^/]+)\/(?:native|import)\//.exec(
                    relativePath,
                )?.[1];
                const subpackageAsset =
                    item !== undefined &&
                    /^(?:native|import)\//.test(relativePath.slice(item.root.length + 1));
                const bundle = assetBundle ?? (subpackageAsset ? item?.name : undefined);
                if (bundle !== undefined && size > 0) {
                    const files = assetFiles.get(size) ?? [];
                    files.push({ path: relativePath, bundle });
                    assetFiles.set(size, files);
                }
            }
        }
    };
    await visit(buildRoot);

    const duplicates: string[] = [];
    for (const files of assetFiles.values()) {
        if (new Set(files.map(({ bundle }) => bundle)).size < 2) {
            continue;
        }
        const matches = new Map<string, typeof files>();
        for (const file of files) {
            const digest = await readDigest(join(buildRoot, file.path));
            const group = matches.get(digest) ?? [];
            group.push(file);
            matches.set(digest, group);
        }
        for (const group of matches.values()) {
            if (new Set(group.map(({ bundle }) => bundle)).size > 1) {
                duplicates.push(
                    group
                        .map(({ path }) => path)
                        .sort()
                        .join(', '),
                );
            }
        }
    }
    return { main, subpackages, duplicates: duplicates.sort() };
}
