import { readFile, readdir } from 'node:fs/promises';
import { dirname, join, sep } from 'node:path';

import { discoverCocosAssetPaths } from '../asset/CocosAssetPaths';
import { verifyGeneratedFiles, writeGeneratedFiles } from '../generate/GeneratedFiles';
import type { GeneratedFile } from '../generate/GeneratedFiles';

import {
    assetRouteKeyField,
    generateAssetRouteTypes,
    validateAssetRoutes,
} from './AssetRouteTables';
import { constantColumnType, constantValueType } from './ConstantTable';
import type { ConstantTableSchema, ConstantValueType } from './ConstantTable';
import { BundleMap, parseBundleMapConfig } from './discover/BundleMap';
import { ConfigDiscovery } from './discover/ConfigDiscovery';
import { ConfigSchemaLoader, workbookSchemaPath } from './discover/ConfigSchemaLoader';
import type { ConfigSchemaBundle } from './discover/ConfigSchemaLoader';
import { parseTableNamespace } from './discover/TableNamespace';
import type { ConfigEnums } from './enums/ConfigEnum';
import { WorkbookReader } from './excel/WorkbookReader';
import { ConfigEnumGenerator } from './generate/ConfigEnumGenerator';
import { ConfigManifestGenerator } from './generate/ConfigManifestGenerator';
import { ConfigTypeGenerator } from './generate/ConfigTypeGenerator';
import type { ConfigTableData } from './generate/ConfigTypeGenerator';
import { TableJsonGenerator } from './generate/TableJsonGenerator';
import { CellConverter } from './validate/CellConverter';
import { ConfigSchemaValidator } from './validate/ConfigSchemaValidator';
import type { ConfigSchemas } from './validate/ConfigSchemaValidator';
import { ReferenceValidator } from './validate/ReferenceValidator';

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

interface WorkbookTable extends ConfigTableData {
    readonly bundle: string;
    readonly outputPath: string;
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
        const tables = await this.loadTables(schemas);
        this.validate(tables, schemas.tables, schemas.enums);
        await this.validateAssetPaths(tables);

        return {
            tableCount: tables.length,
            rowCount: tables.reduce((total, table) => total + table.rows.length, 0),
            generatedFiles: [],
        };
    }

    public async export(): Promise<ConfigPipelineReport> {
        const { files, report } = await this.generate();
        const retired = await this.findRetiredOutputs(report.generatedFiles);
        await writeGeneratedFiles(
            files,
            retired.flatMap((path) => [path, `${path}.meta`]),
        );
        return report;
    }

    public async verifyGenerated(): Promise<ConfigPipelineReport> {
        const { files, report } = await this.generate();
        await verifyGeneratedFiles(files, 'npm run config:export');
        const retired = await this.findRetiredOutputs(report.generatedFiles);
        if (retired.length > 0) {
            throw new Error(
                `${retired.map((path) => `Unexpected generated file: ${path}`).join('\n')}\nRegenerate with npm run config:export`,
            );
        }
        return report;
    }

    private async findRetiredOutputs(expected: readonly string[]): Promise<readonly string[]> {
        const outputRoot = this.getOutputRoot();
        const bundles = new Set(
            expected.filter((path) => path.endsWith('manifest.json')).map((path) => dirname(path)),
        );
        for (const entry of await readDirectory(outputRoot)) {
            if (!entry.isDirectory()) {
                continue;
            }
            const bundle = join(outputRoot, entry.name);
            if (entry.name.startsWith('config-') || (await hasConfigManifest(bundle))) {
                bundles.add(bundle);
            }
        }
        const expectedPaths = new Set(expected);
        const retired: string[] = [];
        for (const bundle of bundles) {
            for (const entry of await readDirectory(bundle, true)) {
                const path = join(entry.parentPath, entry.name);
                const isConfigOutput =
                    path === join(bundle, 'manifest.json') ||
                    (path.startsWith(join(bundle, 'tables') + sep) && entry.name.endsWith('.json'));
                if (entry.isFile() && isConfigOutput && !expectedPaths.has(path)) {
                    retired.push(path);
                }
            }
        }
        const typesRoot = dirname(this.getTypesPath());
        for (const entry of await readDirectory(typesRoot)) {
            const path = join(typesRoot, entry.name);
            if (
                entry.isFile() &&
                ['IdTypes.ts', 'TableKeys.ts', 'AudioRoutes.ts', 'UiRoutes.ts'].includes(
                    entry.name,
                ) &&
                !expectedPaths.has(path)
            ) {
                retired.push(path);
            }
        }
        return retired.sort();
    }

    private async generate(): Promise<{
        readonly files: readonly GeneratedFile[];
        readonly report: ConfigPipelineReport;
    }> {
        const schemas = await this.loadSchemas();
        const tables = await this.loadTables(schemas);
        this.validate(tables, schemas.tables, schemas.enums);

        await this.validateAssetPaths(tables);
        const files: GeneratedFile[] = [];
        const tablesByBundle = new Map<string, ConfigTableData[]>();
        for (const table of tables) {
            const { bundle } = table;
            const outputPath = join(this.getOutputRoot(), bundle, 'tables', table.outputPath);
            files.push({
                path: outputPath,
                content: this.json.generate(table.rows, table.constants),
            });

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
        for (const { fileName, content } of generateAssetRouteTypes(tables)) {
            files.push({ path: join(generatedConfigRoot, fileName), content });
        }
        files.push(
            {
                path: join(generatedConfigRoot, 'ConfigEnums.ts'),
                content: this.enumGenerator.generate(schemas.enums),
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

    private async loadTables(schemas: ConfigSchemaBundle): Promise<readonly WorkbookTable[]> {
        const bundleMap = await this.loadBundleMap();
        const sources = await new ConfigDiscovery(bundleMap).discover(this.getTablesRoot());
        const converter = new CellConverter(schemas.enums);
        const tables: WorkbookTable[] = [];
        const tableKeys = new Set<string>();

        for (const source of sources) {
            let sheets;
            try {
                sheets = await this.reader.read(source.workbookPath);
            } catch (error: unknown) {
                const message = error instanceof Error ? error.message : String(error);
                throw new Error(`Failed to read ${source.relativePath}: ${message}`);
            }
            for (const sheet of sheets) {
                const { tableKey, outputPath } = parseTableNamespace(
                    source.relativePath,
                    sheet.name,
                );
                if (tableKeys.has(tableKey)) {
                    throw new Error(`Duplicate table key: ${tableKey}`);
                }
                tableKeys.add(tableKey);
                const sidecar = schemas.schemaPathByTable.get(tableKey);
                if (sidecar !== undefined && sidecar !== workbookSchemaPath(source.workbookPath)) {
                    throw new Error(
                        `${sidecar} declares ${tableKey} from a different workbook: ${source.relativePath}`,
                    );
                }
                const schema = Object.fromEntries(
                    sheet.fields.map((field, index) => [field, sheet.types[index] ?? 'string']),
                );
                const descriptions = Object.fromEntries(
                    sheet.fields.map((field, index) => [field, sheet.comments[index] ?? '']),
                );
                const constants = schemas.tables[tableKey]?.constants;
                if (constants !== undefined) {
                    assertConstantColumns(schema, constants, tableKey);
                }
                const rows = sheet.rows.map((row, rowIndex) =>
                    convertRow(
                        row,
                        schema,
                        constants,
                        converter,
                        `${source.relativePath}/${sheet.name} row ${rowIndex + 4}`,
                    ),
                );

                assertUniqueIds(tableKey, rows, assetRouteKeyField(tableKey));
                tables.push({
                    tableKey,
                    rows,
                    schema,
                    descriptions,
                    ...(constants === undefined ? {} : { constants }),
                    bundle: source.bundle,
                    outputPath,
                });
            }
        }

        return tables;
    }

    private async validateAssetPaths(tables: readonly ConfigTableData[]): Promise<void> {
        const assets = await discoverCocosAssetPaths(this.options.projectRoot);
        validateAssetRoutes(tables, assets);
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

function assertConstantColumns(
    columns: Readonly<Record<string, string>>,
    constants: ConstantTableSchema,
    tableKey: string,
): void {
    const fields = new Set([
        'id',
        constants.typeField,
        constants.valueField,
        ...constants.metadata,
    ]);
    if (constants.optionsField !== undefined) {
        fields.add(constants.optionsField);
    }
    for (const field of fields) {
        if (!Object.hasOwn(columns, field)) {
            throw new Error(`Constant table ${tableKey} is missing column ${field}`);
        }
    }
}

function convertRow(
    row: Readonly<Record<string, unknown>>,
    columns: Readonly<Record<string, string>>,
    constants: ConstantTableSchema | undefined,
    converter: CellConverter,
    location: string,
): Readonly<Record<string, unknown>> {
    const convert = (field: string, type: string): unknown => {
        const result = converter.convert(type, row[field]);
        if (!result.ok) {
            throw new Error(`${location} field ${field}: ${result.message}`);
        }
        return result.value;
    };
    const fields = Object.entries(columns);
    if (constants === undefined) {
        return Object.fromEntries(fields.map(([field, type]) => [field, convert(field, type)]));
    }
    const kind = constants.typeField;
    const rawType = convert(kind, columns[kind] ?? 'string');
    let valueType: ConstantValueType;
    try {
        valueType = constantValueType(rawType);
    } catch (error: unknown) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`${location} field ${kind}: ${message}`, { cause: error });
    }
    return Object.fromEntries(
        fields.map(([field, declaredType]) => {
            if (field === kind) {
                return [field, valueType];
            }
            const type = constantColumnType(constants, valueType, field, declaredType);
            const raw = row[field];
            if (
                type === 'bool' &&
                field === constants.valueField &&
                typeof raw === 'string' &&
                raw.trim() === ''
            ) {
                throw new Error(`${location} field ${field}: Expected a boolean`);
            }
            return [field, convert(field, type)];
        }),
    );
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

async function hasConfigManifest(bundle: string): Promise<boolean> {
    try {
        const manifest: unknown = JSON.parse(await readFile(join(bundle, 'manifest.json'), 'utf8'));
        return (
            typeof manifest === 'object' &&
            manifest !== null &&
            'version' in manifest &&
            manifest.version === 1 &&
            'tables' in manifest &&
            Array.isArray(manifest.tables) &&
            manifest.tables.length > 0 &&
            manifest.tables.every(
                (entry: unknown) =>
                    typeof entry === 'object' &&
                    entry !== null &&
                    'tableKey' in entry &&
                    typeof entry.tableKey === 'string' &&
                    'hash' in entry &&
                    typeof entry.hash === 'string' &&
                    /^[0-9a-f]{64}$/u.test(entry.hash),
            )
        );
    } catch (error: unknown) {
        if (
            error instanceof SyntaxError ||
            (error instanceof Error && 'code' in error && error.code === 'ENOENT')
        ) {
            return false;
        }
        throw error;
    }
}

function assertUniqueIds(
    tableKey: string,
    rows: readonly Readonly<Record<string, unknown>>[],
    field: string,
): void {
    const ids = new Set<string>();
    for (const row of rows) {
        const id = row[field];
        if (typeof id !== 'string' || id.trim().length === 0) {
            throw new Error(`${tableKey} contains a row without a string ${field}`);
        }
        if (ids.has(id)) {
            throw new Error(`${tableKey} contains duplicate ${field}: ${id}`);
        }
        ids.add(id);
    }
}
