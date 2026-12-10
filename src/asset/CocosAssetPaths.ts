import { readFile, readdir } from 'node:fs/promises';
import { dirname, extname, join, relative } from 'node:path';

interface AssetPath {
    readonly bundle: string;
    readonly path: string;
}

export interface CocosAssetPaths {
    readonly prefabs: readonly AssetPath[];
    readonly audio: readonly AssetPath[];
}

const audioExtensions = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.aac', '.flac']);

export async function discoverCocosAssetPaths(projectRoot: string): Promise<CocosAssetPaths> {
    const root = join(projectRoot, 'assets');
    if (!(await readdir(projectRoot)).includes('assets')) {
        return { prefabs: [], audio: [] };
    }
    const entries = await readdir(root, { recursive: true, withFileTypes: true });
    const metadataFiles = new Set(
        entries
            .filter((entry) => entry.isFile() && entry.name.endsWith('.meta'))
            .map((entry) => join(entry.parentPath, entry.name)),
    );
    const bundles = new Map<string, string>();
    const names = new Set<string>();
    for (const entry of entries) {
        if (!entry.isDirectory()) {
            continue;
        }
        const directory = join(entry.parentPath, entry.name);
        if (!metadataFiles.has(directory + '.meta')) {
            continue;
        }
        const metadata: unknown = JSON.parse(await readFile(directory + '.meta', 'utf8'));
        if (typeof metadata !== 'object' || metadata === null || !('userData' in metadata)) {
            continue;
        }
        const data = metadata.userData;
        if (
            typeof data !== 'object' ||
            data === null ||
            !('isBundle' in data) ||
            data.isBundle !== true
        ) {
            continue;
        }
        const name =
            'bundleName' in data && typeof data.bundleName === 'string' && data.bundleName !== ''
                ? data.bundleName
                : entry.name;
        if (names.has(name)) {
            throw new Error('Duplicate Cocos Bundle name: ' + name);
        }
        names.add(name);
        bundles.set(directory, name);
    }

    const prefabs = new Map<string, AssetPath>();
    const audio = new Map<string, AssetPath>();
    for (const entry of entries) {
        const extension = extname(entry.name);
        const kind = extension.toLowerCase();
        const paths = kind === '.prefab' ? prefabs : audioExtensions.has(kind) ? audio : undefined;
        if (!entry.isFile() || paths === undefined) {
            continue;
        }
        let directory = entry.parentPath;
        while (directory !== root && !bundles.has(directory)) {
            directory = dirname(directory);
        }
        const bundle = bundles.get(directory);
        if (bundle === undefined) {
            continue;
        }
        const path = relative(
            directory,
            join(entry.parentPath, entry.name.slice(0, -extension.length)),
        ).replaceAll('\\', '/');
        const key = JSON.stringify([bundle, path]);
        if (paths.has(key)) {
            throw new Error('Ambiguous Cocos asset path: ' + bundle + '/' + path);
        }
        paths.set(key, { bundle, path });
    }
    const sorted = (paths: Map<string, AssetPath>): AssetPath[] =>
        [...paths.values()].sort(
            (left, right) =>
                left.bundle.localeCompare(right.bundle) || left.path.localeCompare(right.path),
        );
    return { prefabs: sorted(prefabs), audio: sorted(audio) };
}
