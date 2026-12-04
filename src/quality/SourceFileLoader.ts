import { readdir, readFile } from 'node:fs/promises';
import { join, relative } from 'node:path';

import type { SourceFileInput } from './NamingVerifier.js';

const SKIPPED_DIRECTORIES = new Set(['node_modules', 'library', 'temp', 'build', 'dist']);

export async function loadSourceFiles(
    root: string,
    relativeRoots: readonly string[],
): Promise<readonly SourceFileInput[]> {
    const files: SourceFileInput[] = [];
    for (const relativeRoot of relativeRoots) {
        const absoluteRoot = join(root, relativeRoot);
        const entries = await readdir(absoluteRoot, {
            withFileTypes: true,
            recursive: true,
        });
        for (const entry of entries) {
            if (
                !entry.isFile() ||
                !entry.name.endsWith('.ts') ||
                entry.name.endsWith('.d.ts') ||
                entry.parentPath.split(/[\\/]/).some((segment) => SKIPPED_DIRECTORIES.has(segment))
            ) {
                continue;
            }

            const path = join(entry.parentPath, entry.name);
            files.push({
                path: relative(root, path).replaceAll('\\', '/'),
                content: await readFile(path, 'utf8'),
            });
        }
    }

    return files.sort((left, right) => left.path.localeCompare(right.path));
}
