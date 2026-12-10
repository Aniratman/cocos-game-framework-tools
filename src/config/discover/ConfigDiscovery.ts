import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { BundleMap } from './BundleMap';
export interface ConfigWorkbookSource {
    readonly workbookPath: string;
    readonly relativePath: string;
    readonly bundle: string;
}

/**
 * 发现工作簿并为其目录解析配置 Bundle。
 *
 * 调用示例：`new ConfigDiscovery(bundleMap).discover('configs/tables')`。
 */
export class ConfigDiscovery {
    public constructor(private readonly bundles: BundleMap) {}

    public async discover(root: string): Promise<readonly ConfigWorkbookSource[]> {
        const files = await findConfigWorkbooks(root);
        return files.map((workbookPath) => {
            const relativePath = relative(root, workbookPath).replaceAll('\\', '/');
            const folderPath = relativePath.split('/').slice(0, -1).join('/');
            return { workbookPath, relativePath, bundle: this.bundles.resolve(folderPath).bundle };
        });
    }
}

export function isConfigWorkbookName(name: string): boolean {
    return !name.startsWith('~$') && /\.xlsx$/iu.test(name);
}

export async function findConfigWorkbooks(root: string): Promise<readonly string[]> {
    const result: string[] = [];
    const visit = async (directory: string): Promise<void> => {
        const entries = await readdir(directory, { withFileTypes: true });
        entries.sort((left, right) => left.name.localeCompare(right.name));

        for (const entry of entries) {
            const fullPath = join(directory, entry.name);
            if (entry.isDirectory() && entry.name !== 'identity') {
                await visit(fullPath);
            } else if (entry.isFile() && isConfigWorkbookName(entry.name)) {
                result.push(fullPath);
            }
        }
    };

    await visit(root);
    return result;
}
