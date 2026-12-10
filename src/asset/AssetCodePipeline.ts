import { join } from 'node:path';

import { WorkbookReader } from '../config/excel/WorkbookReader';
import { verifyGeneratedFiles, writeGeneratedFiles } from '../generate/GeneratedFiles';
import type { GeneratedFile } from '../generate/GeneratedFiles';

import { AssetCodeCodec } from './AssetCodeCodec';
import { AssetCodeLayout } from './AssetCodeLayout';
import { AssetCodeRegistry } from './AssetCodeRegistry';
import type { AssetCodeEntry } from './AssetCodeRegistry';

export interface AssetCodePipelineOptions {
    readonly projectRoot: string;
    readonly workbookPath?: string;
}

export class AssetCodePipeline {
    private readonly codec = new AssetCodeCodec(AssetCodeLayout.Version1);

    public constructor(private readonly options: AssetCodePipelineOptions) {}

    public async allocate(): Promise<ReadonlyMap<string, number>> {
        const { codes, file } = await this.generate();
        await writeGeneratedFiles([file]);
        return codes;
    }

    public async verifyGenerated(): Promise<ReadonlyMap<string, number>> {
        const { codes, file } = await this.generate();
        await verifyGeneratedFiles([file], 'npm run asset:allocate');
        return codes;
    }

    private async generate(): Promise<{
        readonly codes: ReadonlyMap<string, number>;
        readonly file: GeneratedFile;
    }> {
        const workbookPath =
            this.options.workbookPath ??
            join(this.options.projectRoot, 'configs', 'tables', 'shared', 'asset', 'Assets.xlsx');
        const sheets = await new WorkbookReader().read(workbookPath);
        const definitions = sheets.find((sheet) => sheet.name === 'AssetDefinition');
        if (definitions === undefined) {
            throw new Error(`Asset workbook ${workbookPath} is missing AssetDefinition`);
        }

        const entries: AssetCodeEntry[] = [];
        const codes = new Map<string, number>();
        const used = new Set<number>();
        for (const row of definitions.rows) {
            const key = String(row.id ?? '');
            const assetCode = String(row.assetCode ?? '');
            const domain = Number(row.domain);
            const kind = Number(row.kind);
            if (key.length === 0 || !/^0x[0-9a-f]{8}$/i.test(assetCode)) {
                throw new Error(`Invalid asset row: ${key || '<empty>'}`);
            }

            const code = Number.parseInt(assetCode.slice(2), 16) >>> 0;
            const parts = this.codec.unpack(code);
            if (
                parts.layoutVersion !== AssetCodeLayout.Version1.layoutVersion ||
                parts.domain !== domain ||
                parts.kind !== kind
            ) {
                throw new Error(`AssetCode does not match domain/kind: ${key}`);
            }
            if (used.has(code)) {
                throw new Error(`Duplicate AssetCode: ${assetCode}`);
            }

            used.add(code);
            entries.push({
                key,
                code,
                status: 'active',
            });
            codes.set(key, code);
        }

        const registry = AssetCodeRegistry.fromJson({
            version: 1,
            assets: entries,
        });
        const outputPath = join(
            this.options.projectRoot,
            'configs',
            'identity',
            'AssetCodeRegistry.json',
        );
        const content = `${JSON.stringify(
            { version: registry.version, assets: registry.assets },
            null,
            4,
        )}\n`;
        return { codes, file: { path: outputPath, content } };
    }
}
