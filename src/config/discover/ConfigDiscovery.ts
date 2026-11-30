import { readdir } from 'node:fs/promises';
import { join, relative } from 'node:path';

import { BundleMap } from './BundleMap';
import { parseTableNamespace } from './TableNamespace';
import type { TableNamespace } from './TableNamespace';

export interface ConfigWorkbookSource {
    readonly workbookPath: string;
    readonly relativePath: string;
    readonly namespace: string;
    readonly bundle: string;
    readonly phase: string;
}

export interface ConfigDiscoveryResult {
    readonly source: ConfigWorkbookSource;
    readonly sheets: readonly TableNamespace[];
}

const DEFAULT_BUNDLE_MAP = new BundleMap({
    rules: [
        {
            match: 'shared/**',
            bundle: 'config-common',
            phase: 'boot',
        },
        {
            match: 'arpg/**',
            bundle: 'config-arpg',
            phase: 'run',
        },
    ],
});

/**
 * 按目录和 Sheet 发现 Excel 配置。
 *
 * 调用示例：`new ConfigDiscovery().discover('configs/tables')`。
 * 注意事项：目录、文件与 Sheet 均按 ordinal 顺序稳定输出，保证导出可复现。
 */
export class ConfigDiscovery {
    public constructor(private readonly bundles: BundleMap = DEFAULT_BUNDLE_MAP) {}

    public async discover(root: string): Promise<readonly ConfigDiscoveryResult[]> {
        const files = await this.findWorkbooks(root);
        const results: ConfigDiscoveryResult[] = [];

        for (const workbookPath of files) {
            const relativePath = relative(root, workbookPath).replaceAll('\\', '/');
            const folderPath = relativePath.split('/').slice(0, -1).join('/');
            const namespace = folderPath.replaceAll('/', '.');
            const resolved = this.bundles.resolve(folderPath);
            const sheets = sheetNamesFromPath(relativePath);
            results.push({
                source: {
                    workbookPath,
                    relativePath,
                    namespace,
                    bundle: resolved.bundle,
                    phase: resolved.phase,
                },
                sheets,
            });
        }

        return results;
    }

    private async findWorkbooks(root: string): Promise<string[]> {
        const result: string[] = [];
        const visit = async (directory: string): Promise<void> => {
            const entries = await readdir(directory, {
                withFileTypes: true,
            });
            entries.sort((left, right) => left.name.localeCompare(right.name));

            for (const entry of entries) {
                if (
                    entry.name.startsWith('~$') ||
                    entry.name === 'schema' ||
                    entry.name === 'identity'
                ) {
                    continue;
                }

                const fullPath = join(directory, entry.name);
                if (entry.isDirectory()) {
                    await visit(fullPath);
                    continue;
                }

                if (entry.isFile() && entry.name.toLowerCase().endsWith('.xlsx')) {
                    result.push(fullPath);
                }
            }
        };

        await visit(root);
        return result;
    }
}

function sheetNamesFromPath(relativePath: string): readonly TableNamespace[] {
    const workbookName = relativePath.split('/').at(-1) ?? relativePath;
    const stem = workbookName.replace(/\.xlsx$/i, '');
    return [parseTableNamespace(relativePath, stem)];
}
