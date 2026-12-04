import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, join, relative } from 'node:path';

import { parseConfigEnumType } from './enums/ConfigEnum.js';
import type { ConfigEnumValue } from './enums/ConfigEnum.js';
import { WorkbookReader } from './excel/WorkbookReader.js';
import type { WorkbookSheet } from './excel/WorkbookReader.js';

export interface ConfigSchemaInitializerOptions {
    readonly projectRoot: string;
    readonly tablesRoot?: string;
}

interface WorkbookInput {
    readonly path: string;
    readonly schemaPath: string;
    readonly folder: string;
    readonly sheets: readonly WorkbookSheet[];
}

interface EnumUsage {
    readonly comment: string;
    readonly values: Map<string, ConfigEnumValue>;
}

interface EnumMemberSkeleton {
    readonly key: string;
    readonly value: ConfigEnumValue;
    readonly comment: string;
}

interface EnumDefinitionSkeleton {
    readonly comment: string;
    readonly members: readonly EnumMemberSkeleton[];
}

interface SchemaDocument {
    enums: Record<string, EnumDefinitionSkeleton>;
    tables: Record<string, unknown>;
    readonly [key: string]: unknown;
}

export class ConfigSchemaInitializer {
    private readonly reader = new WorkbookReader();

    public constructor(private readonly options: ConfigSchemaInitializerOptions) {}

    public async initialize(): Promise<readonly string[]> {
        const tablesRoot = this.getTablesRoot();
        const workbooks = await this.loadWorkbooks(tablesRoot);
        const documents = new Map<string, SchemaDocument>();
        const existingEnums = new Set<string>();

        for (const workbook of workbooks) {
            const document = await readSchemaDocument(workbook.schemaPath);
            if (document === undefined) {
                continue;
            }
            documents.set(workbook.path, document);
            for (const name of Object.keys(document.enums)) {
                existingEnums.add(name);
            }
        }

        const written: string[] = [];
        for (const workbook of workbooks) {
            const existing = documents.get(workbook.path);
            const document = existing ?? { enums: {}, tables: {} };
            let changed = existing === undefined;

            if (existing === undefined) {
                for (const sheet of workbook.sheets) {
                    document.tables[`${workbook.folder}.${sheet.name}`] = {};
                }
            }

            for (const [name, usage] of collectEnumUsages(workbook)) {
                if (existingEnums.has(name)) {
                    continue;
                }
                document.enums[name] = {
                    comment: usage.comment,
                    members: inferMembers(usage.values),
                };
                existingEnums.add(name);
                changed = true;
            }

            if (!changed) {
                continue;
            }

            await mkdir(dirname(workbook.schemaPath), { recursive: true });
            await writeFile(workbook.schemaPath, `${JSON.stringify(document, null, 4)}\n`, 'utf8');
            written.push(workbook.schemaPath);
        }

        return written;
    }

    private async loadWorkbooks(tablesRoot: string): Promise<readonly WorkbookInput[]> {
        const result: WorkbookInput[] = [];
        for (const path of await findWorkbooks(tablesRoot)) {
            const relativeWorkbook = relative(tablesRoot, path);
            const namespace = relativeWorkbook.split(/[\\/]/u)[0];
            if (namespace === undefined || namespace.length === 0) {
                throw new Error(`Workbook must be inside a namespace: ${path}`);
            }
            result.push({
                path,
                schemaPath: join(
                    tablesRoot,
                    namespace,
                    'schema',
                    `${basename(path, '.xlsx')}.schema.json`,
                ),
                folder: relative(tablesRoot, dirname(path)).split(/[\\/]/u).join('.'),
                sheets: await this.reader.read(path),
            });
        }
        return result;
    }

    private getTablesRoot(): string {
        return this.options.tablesRoot ?? join(this.options.projectRoot, 'configs', 'tables');
    }
}

function collectEnumUsages(workbook: WorkbookInput): ReadonlyMap<string, EnumUsage> {
    const usages = new Map<string, EnumUsage>();
    for (const sheet of workbook.sheets) {
        for (let index = 0; index < sheet.fields.length; index += 1) {
            const field = sheet.fields[index];
            const type = sheet.types[index];
            if (field === undefined || type === undefined) {
                continue;
            }
            const enumType = parseConfigEnumType(type);
            if (enumType === undefined) {
                continue;
            }

            const usage = usages.get(enumType.name) ?? {
                comment: sheet.comments[index]?.trim() ?? '',
                values: new Map<string, ConfigEnumValue>(),
            };
            for (const row of sheet.rows) {
                for (const value of enumValues(row[field])) {
                    const key = `${typeof value}:${String(value)}`;
                    if (!usage.values.has(key)) {
                        usage.values.set(key, value);
                    }
                }
            }
            usages.set(enumType.name, usage);
        }
    }
    return usages;
}

function enumValues(value: unknown): readonly ConfigEnumValue[] {
    const values = Array.isArray(value) ? value : splitEnumCell(value);
    const result: ConfigEnumValue[] = [];
    for (const item of values) {
        if (typeof item === 'number' && Number.isFinite(item)) {
            result.push(item);
            continue;
        }
        if (typeof item === 'string' && item.trim().length > 0) {
            const text = item.trim();
            const number = Number(text);
            result.push(Number.isFinite(number) && text === String(number) ? number : text);
        }
    }
    return result;
}

function splitEnumCell(value: unknown): readonly unknown[] {
    if (typeof value !== 'string') {
        return value === null || value === undefined ? [] : [value];
    }
    const text = value.trim();
    if (text.length === 0) {
        return [];
    }
    if (text.startsWith('[') && text.endsWith(']')) {
        try {
            const parsed: unknown = JSON.parse(text);
            if (Array.isArray(parsed)) {
                return parsed;
            }
        } catch {
            // Fall back to delimiter parsing for hand-written arrays.
        }
    }
    return text.split(/[,;|]/u);
}

function inferMembers(values: ReadonlyMap<string, ConfigEnumValue>): readonly EnumMemberSkeleton[] {
    const keys = new Set<string>();
    return Array.from(values.values()).map((value) => {
        const baseKey = toEnumKey(value);
        let key = baseKey;
        let suffix = 2;
        while (keys.has(key)) {
            key = `${baseKey}${suffix}`;
            suffix += 1;
        }
        keys.add(key);
        return { key, value, comment: '' };
    });
}

function toEnumKey(value: ConfigEnumValue): string {
    if (typeof value === 'number') {
        return `Value${Math.abs(value)}`;
    }
    const words = value
        .trim()
        .split(/[^A-Za-z0-9]+/u)
        .filter((word) => word.length > 0);
    if (words.length === 0) {
        return 'Value';
    }
    const key = words.map((word) => `${word.charAt(0).toUpperCase()}${word.slice(1)}`).join('');
    return /^[A-Za-z]/u.test(key) ? key : `Value${key}`;
}

async function readSchemaDocument(path: string): Promise<SchemaDocument | undefined> {
    let content: string;
    try {
        content = await readFile(path, 'utf8');
    } catch (error: unknown) {
        if (isNodeError(error) && error.code === 'ENOENT') {
            return undefined;
        }
        throw error;
    }

    const parsed: unknown = JSON.parse(content);
    const document = requireRecord(parsed, `Config schema root must be an object: ${path}`);
    return {
        ...document,
        enums: requireRecord(
            document.enums ?? {},
            `Config schema enums must be an object: ${path}`,
        ),
        tables: requireRecord(
            document.tables ?? {},
            `Config schema tables must be an object: ${path}`,
        ),
    } as SchemaDocument;
}

function requireRecord(value: unknown, message: string): Record<string, unknown> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new Error(message);
    }
    return value as Record<string, unknown>;
}

async function findWorkbooks(root: string): Promise<readonly string[]> {
    const results: string[] = [];
    const visit = async (directory: string): Promise<void> => {
        const entries = await readdir(directory, { withFileTypes: true });
        entries.sort((left, right) => left.name.localeCompare(right.name));
        for (const entry of entries) {
            const path = join(directory, entry.name);
            if (entry.isDirectory()) {
                await visit(path);
            } else if (entry.isFile() && entry.name.endsWith('.xlsx')) {
                results.push(path);
            }
        }
    };
    await visit(root);
    return results;
}

function isNodeError(error: unknown): error is NodeJS.ErrnoException {
    return error instanceof Error && 'code' in error;
}
