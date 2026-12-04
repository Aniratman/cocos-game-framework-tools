import { readFile, readdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { verifyGeneratedFiles, writeGeneratedFiles } from '../generate/GeneratedFiles.js';
import type { GeneratedFile } from '../generate/GeneratedFiles.js';

import { BundleMap, parseBundleMapConfig } from './discover/BundleMap.js';
import { ConfigDiscovery } from './discover/ConfigDiscovery.js';
import { ConfigSchemaLoader } from './discover/ConfigSchemaLoader.js';
import type { ConfigSchemaBundle } from './discover/ConfigSchemaLoader.js';
import type { ConfigEnums } from './enums/ConfigEnum.js';
import { WorkbookReader } from './excel/WorkbookReader.js';
import { ConfigEnumGenerator } from './generate/ConfigEnumGenerator.js';
import { ConfigManifestGenerator } from './generate/ConfigManifestGenerator.js';
import { ConfigTypeGenerator } from './generate/ConfigTypeGenerator.js';
import type { ConfigTableData } from './generate/ConfigTypeGenerator.js';
import { TableJsonGenerator } from './generate/TableJsonGenerator.js';
import { CellConverter } from './validate/CellConverter.js';
import { ConfigSchemaValidator } from './validate/ConfigSchemaValidator.js';
import type { ConfigSchemas } from './validate/ConfigSchemaValidator.js';
import { ReferenceValidator } from './validate/ReferenceValidator.js';

export interface ConfigPipelineOptions {
    readonly projectRoot: string;
    readonly tablesRoot?: string;
    readonly outputRoot?: string;
    readonly typesPath?: string;
}

export interface ConfigPipelineReport {
    readonly tableCount: number;
    readonly rowCount: number;
    readonly generatedFiles: readonly string[];
}

/**
 * Excel 配置校验与导出流水线。
 *
 * 调用示例：`new ConfigPipeline({ projectRoot: process.cwd() }).export()`。
 * 注意事项：所有业务数值只来源于 Excel；写入目标必须在项目根目录内。
 */
export class ConfigPipeline {
    private readonly reader = new WorkbookReader();
    private readonly enumGenerator = new ConfigEnumGenerator();
    private readonly validator = new ReferenceValidator();
    private readonly schemaLoader = new ConfigSchemaLoader();
    private readonly schemaValidator = new ConfigSchemaValidator();
    private readonly json = new TableJsonGenerator();
    private readonly types = new ConfigTypeGenerator();
    private readonly manifest = new ConfigManifestGenerator();

    public constructor(private readonly options: ConfigPipelineOptions) {}

    public async check(): Promise<ConfigPipelineReport> {
        const schemas = await this.loadSchemas();
        const loaded = await this.loadTables(schemas.enums);
        this.validate(loaded.tables, schemas.tables, schemas.enums);

        return {
            tableCount: loaded.tables.length,
            rowCount: loaded.tables.reduce((total, table) => total + table.rows.length, 0),
            generatedFiles: [],
        };
    }

    public async export(): Promise<ConfigPipelineReport> {
        const { files, report } = await this.generate();
        await writeGeneratedFiles(files);
        return report;
    }

    public async verifyGenerated(): Promise<ConfigPipelineReport> {
        const { files, report } = await this.generate();
        await verifyGeneratedFiles(files, 'npm run config:export');
        await this.verifyNoRetiredOutputs(report.generatedFiles);
        return report;
    }

    private async verifyNoRetiredOutputs(expected: readonly string[]): Promise<void> {
        const outputRoot = this.getOutputRoot();
        const bundles = new Set(
            expected.filter((path) => path.endsWith('manifest.json')).map((path) => dirname(path)),
        );
        for (const entry of await readDirectory(outputRoot)) {
            if (entry.isDirectory() && entry.name.startsWith('config-')) {
                bundles.add(join(outputRoot, entry.name));
            }
        }
        const expectedPaths = new Set(expected);
        const retired: string[] = [];
        for (const bundle of bundles) {
            for (const entry of await readDirectory(bundle, true)) {
                const path = join(entry.parentPath, entry.name);
                const isConfigOutput =
                    path === join(bundle, 'manifest.json') ||
                    (path.startsWith(join(bundle, 'tables', '/')) && entry.name.endsWith('.json'));
                if (entry.isFile() && isConfigOutput && !expectedPaths.has(path)) {
                    retired.push(`Unexpected generated file: ${path}`);
                }
            }
        }
        if (retired.length > 0) {
            throw new Error(`${retired.sort().join('\n')}\nRemove retired generated outputs.`);
        }
    }

    private async generate(): Promise<{
        readonly files: readonly GeneratedFile[];
        readonly report: ConfigPipelineReport;
    }> {
        const schemas = await this.loadSchemas();
        const { tables, bundleByTableKey } = await this.loadTables(schemas.enums);
        this.validate(tables, schemas.tables, schemas.enums);

        const files: GeneratedFile[] = [];
        const tablesByBundle = new Map<string, ConfigTableData[]>();
        for (const table of tables) {
            const bundle = bundleByTableKey.get(table.tableKey);
            if (bundle === undefined) {
                throw new Error(`Missing bundle mapping for ${table.tableKey}`);
            }
            const relativeOutput = table.tableKey.replaceAll('.', '/');
            const outputPath = join(
                this.getOutputRoot(),
                bundle,
                'tables',
                `${relativeOutput}.json`,
            );
            files.push({ path: outputPath, content: this.json.generate(table.rows) });

            const bundleTables = tablesByBundle.get(bundle) ?? [];
            bundleTables.push(table);
            tablesByBundle.set(bundle, bundleTables);
        }

        for (const [bundle, bundleTables] of tablesByBundle) {
            const manifestPath = join(this.getOutputRoot(), bundle, 'manifest.json');
            files.push({ path: manifestPath, content: this.manifest.generate(bundleTables) });
        }

        files.push({
            path: this.getTypesPath(),
            content: this.types.generate(tables, schemas.tables, schemas.enums),
        });
        const generatedConfigRoot = dirname(this.getTypesPath());
        files.push(
            {
                path: join(generatedConfigRoot, 'ConfigEnums.ts'),
                content: this.enumGenerator.generate(schemas.enums),
            },
            {
                path: join(generatedConfigRoot, 'TableKeys.ts'),
                content: this.types.generateTableKeys(tables),
            },
            {
                path: join(generatedConfigRoot, 'IdTypes.ts'),
                content: this.types.generateIdTypes(tables),
            },
            {
                path: join(generatedConfigRoot, 'TableRegistry.ts'),
                content: this.types.generateTableRegistry(tables),
            },
        );

        return {
            files,
            report: {
                tableCount: tables.length,
                rowCount: tables.reduce((total, table) => total + table.rows.length, 0),
                generatedFiles: files.map((file) => file.path),
            },
        };
    }

    private async loadTables(enums: ConfigEnums): Promise<{
        readonly tables: readonly ConfigTableData[];
        readonly bundleByTableKey: ReadonlyMap<string, string>;
    }> {
        const bundleMap = await this.loadBundleMap();
        const sources = await new ConfigDiscovery(bundleMap).discover(this.getTablesRoot());
        const converter = new CellConverter(enums);
        const tables: ConfigTableData[] = [];
        const bundleByTableKey = new Map<string, string>();
        const tableKeys = new Set<string>();

        for (const source of sources) {
            let sheets;
            try {
                sheets = await this.reader.read(source.source.workbookPath);
            } catch (error: unknown) {
                const message = error instanceof Error ? error.message : String(error);
                throw new Error(`Failed to read ${source.source.relativePath}: ${message}`);
            }
            for (const sheet of sheets) {
                const folder = source.source.relativePath.split('/').slice(0, -1).join('.');
                const tableKey = `${folder}.${sheet.name}`;
                if (tableKeys.has(tableKey)) {
                    throw new Error(`Duplicate table key: ${tableKey}`);
                }
                tableKeys.add(tableKey);
                const schema = Object.fromEntries(
                    sheet.fields.map((field, index) => [field, sheet.types[index] ?? 'string']),
                );
                const descriptions = Object.fromEntries(
                    sheet.fields.map((field, index) => [field, sheet.comments[index] ?? '']),
                );
                const rows = sheet.rows.map((row, rowIndex) => {
                    const converted: Record<string, unknown> = {};
                    for (const [field, type] of Object.entries(schema)) {
                        const value = converter.convert(type, row[field]);
                        if (!value.ok) {
                            throw new Error(
                                `${source.source.relativePath}/${sheet.name} row ${rowIndex + 4} field ${field}: ${value.message}`,
                            );
                        }
                        converted[field] = value.value;
                    }
                    return converted;
                });

                assertUniqueIds(tableKey, rows);
                tables.push({
                    tableKey,
                    rows,
                    schema,
                    descriptions,
                });
                bundleByTableKey.set(tableKey, source.source.bundle);
            }
        }

        return {
            tables,
            bundleByTableKey,
        };
    }

    private async loadBundleMap(): Promise<BundleMap> {
        const path = join(this.options.projectRoot, 'configs', 'bundle-map.json');
        const content = await readFile(path, 'utf8');
        return new BundleMap(parseBundleMapConfig(JSON.parse(content) as unknown));
    }

    private async loadSchemas(): Promise<ConfigSchemaBundle> {
        return this.schemaLoader.load(this.getTablesRoot());
    }

    private validate(
        tables: readonly ConfigTableData[],
        schemas: ConfigSchemas,
        enums: ConfigEnums,
    ): void {
        const references = this.validator.validate(tables);
        const schemaValidation = this.schemaValidator.validate(tables, schemas, enums);
        const issues = [...references.issues, ...schemaValidation.issues];
        if (issues.length > 0) {
            throw new Error(issues.map((issue) => issue.message).join('\n'));
        }
    }

    private getTablesRoot(): string {
        return this.options.tablesRoot ?? join(this.options.projectRoot, 'configs', 'tables');
    }

    private getOutputRoot(): string {
        return this.options.outputRoot ?? join(this.options.projectRoot, 'assets', 'bundles');
    }

    private getTypesPath(): string {
        return (
            this.options.typesPath ??
            join(
                this.options.projectRoot,
                'assets',
                'scripts',
                'generated',
                'config',
                'ConfigTypes.ts',
            )
        );
    }
}

async function readDirectory(path: string, recursive = false) {
    try {
        return await readdir(path, { recursive, withFileTypes: true });
    } catch (error: unknown) {
        if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
            return [];
        }
        throw error;
    }
}

function assertUniqueIds(
    tableKey: string,
    rows: readonly Readonly<Record<string, unknown>>[],
): void {
    const ids = new Set<string>();
    for (const row of rows) {
        const id = row.id;
        if (typeof id !== 'string' || id.length === 0) {
            throw new Error(`${tableKey} contains a row without a string id`);
        }
        if (ids.has(id)) {
            throw new Error(`${tableKey} contains duplicate id: ${id}`);
        }
        ids.add(id);
    }
}
