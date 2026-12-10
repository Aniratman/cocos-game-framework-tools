import type { PathLike } from 'node:fs';
import { mkdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { ConfigPipeline } from '../../src/config/ConfigPipeline';
import { createWorkbookFixture, removeWorkbookFixture } from '../support/WorkbookFixture';

const directories: string[] = [];
const { failRename } = vi.hoisted(() => ({ failRename: vi.fn<(path: string) => void>() }));

vi.mock(import('node:fs/promises'), async (importOriginal) => {
    const actual = await importOriginal();
    return {
        ...actual,
        rename: async (source: PathLike, target: PathLike) => {
            failRename(String(target));
            await actual.rename(source, target);
        },
    };
});

afterEach(async () => {
    failRename.mockReset();
    await Promise.all(directories.splice(0).map(removeWorkbookFixture));
});

describe('Config pipeline', () => {
    it('uses the project bundle map when exporting tables', async () => {
        const fixture = await createWorkbookFixture({
            Config: [
                ['id', 'value'],
                ['string', 'string'],
                ['ID', 'Value'],
                ['config.test', 'ok'],
            ],
        });
        directories.push(fixture.directory);

        const workbookPath = join(
            fixture.directory,
            'configs',
            'tables',
            'custom',
            'test',
            'config workbook.xlsx',
        );
        await mkdir(dirname(workbookPath), { recursive: true });
        await rename(fixture.path, workbookPath);
        await writeFile(
            join(fixture.directory, 'configs', 'bundle-map.json'),
            JSON.stringify({
                rules: [{ match: 'custom/**', bundle: 'config-custom', phase: 'run' }],
            }),
            'utf8',
        );
        const schemaPath = join(
            fixture.directory,
            'configs',
            'tables',
            'custom',
            'test',
            'config workbook.schema.json',
        );
        await mkdir(dirname(schemaPath), { recursive: true });
        await writeFile(
            schemaPath,
            JSON.stringify({
                tables: {
                    'custom.test.Config': {},
                },
            }),
            'utf8',
        );

        const pipeline = new ConfigPipeline({
            projectRoot: fixture.directory,
        });

        const tablePath = join(
            fixture.directory,
            'assets',
            'bundles',
            'config-custom',
            'tables',
            'custom',
            'test',
            'Config.json',
        );
        await expect(pipeline.verifyGenerated()).rejects.toThrow(/Missing.*Config\.json/);
        const report = await pipeline.export();
        expect(report.generatedFiles).toContain(tablePath);
        await expect(pipeline.verifyGenerated()).resolves.toEqual(report);

        const retiredTablePath = join(dirname(tablePath), 'Retired.json');
        await writeFile(retiredTablePath, '[]\n', 'utf8');
        await expect(pipeline.verifyGenerated()).rejects.toThrow(/Unexpected.*Retired\.json/);
        await expect(readFile(retiredTablePath, 'utf8')).resolves.toBe('[]\n');
        await writeFile(`${retiredTablePath}.meta`, '{}\n', 'utf8');
        const unrelatedAsset = join(dirname(tablePath), 'unrelated.txt');
        await writeFile(unrelatedAsset, 'keep', 'utf8');
        await pipeline.export();
        await expect(pipeline.verifyGenerated()).resolves.toEqual(report);
        await expect(readFile(retiredTablePath)).rejects.toThrow('ENOENT');
        await expect(readFile(`${retiredTablePath}.meta`)).rejects.toThrow('ENOENT');
        await expect(readFile(unrelatedAsset, 'utf8')).resolves.toBe('keep');

        await writeFile(tablePath, 'stale', 'utf8');
        await writeFile(retiredTablePath, '[]\n', 'utf8');
        await expect(pipeline.verifyGenerated()).rejects.toThrow(/Stale.*Config\.json/);
        await expect(readFile(tablePath, 'utf8')).resolves.toBe('stale');

        const typesPath = join(fixture.directory, 'assets/scripts/generated/config/ConfigTypes.ts');
        failRename.mockImplementation((target) => {
            if (target === typesPath) {
                throw new Error('output is locked');
            }
        });
        await expect(pipeline.export()).rejects.toThrow('output is locked');
        await expect(readFile(tablePath, 'utf8')).resolves.toBe('stale');
        await expect(readFile(retiredTablePath, 'utf8')).resolves.toBe('[]\n');
        failRename.mockReset();

        await rm(dirname(typesPath), { recursive: true });
        await writeFile(dirname(typesPath), 'blocked output directory', 'utf8');
        await expect(pipeline.export()).rejects.toThrow();
        await expect(readFile(tablePath, 'utf8')).resolves.toBe('stale');
    });

    it('rejects an invalid worksheet name during check', async () => {
        const fixture = await createWorkbookFixture({
            'bad-name': [['id'], ['string'], ['ID'], ['config.test']],
        });
        directories.push(fixture.directory);
        const workbookPath = join(fixture.directory, 'configs/tables/custom/test/Config.xlsx');
        await mkdir(dirname(workbookPath), { recursive: true });
        await rename(fixture.path, workbookPath);
        await writeFile(
            join(fixture.directory, 'configs/bundle-map.json'),
            JSON.stringify({
                rules: [{ match: 'custom/**', bundle: 'config-custom', phase: 'run' }],
            }),
        );

        const pipeline = new ConfigPipeline({ projectRoot: fixture.directory });
        await expect(pipeline.check()).rejects.toThrow(/Sheet.*bad-name/);
    });

    it('validates integer ranges and removes generated tables from a retired custom bundle', async () => {
        const fixture = await createWorkbookFixture({
            Rules: [
                ['id', 'columns', 'moves'],
                ['string', 'number', 'number'],
                ['ID', 'Columns', 'Moves'],
                ['trial', 2, 3.5],
            ],
        });
        directories.push(fixture.directory);
        const tables = join(fixture.directory, 'configs/tables/custom');
        const workbook = join(tables, 'gameplay/Rules.xlsx');
        const schema = join(tables, 'gameplay/Rules.schema.json');
        const map = join(fixture.directory, 'configs/bundle-map.json');
        await mkdir(dirname(workbook), { recursive: true });
        await mkdir(dirname(schema), { recursive: true });
        await rename(fixture.path, workbook);
        await writeFile(
            schema,
            JSON.stringify({
                tables: {
                    'custom.gameplay.Rules': {
                        fields: { columns: { min: 3 }, moves: { integer: true } },
                    },
                },
            }),
        );
        await writeFile(
            map,
            JSON.stringify({
                rules: [{ match: 'custom/**', bundle: 'old-data', phase: 'run' }],
            }),
        );
        const pipeline = new ConfigPipeline({ projectRoot: fixture.directory });
        await expect(pipeline.check()).rejects.toThrow(/below minimum:[^\n]+columns=2/);
        await expect(pipeline.check()).rejects.toThrow(/Expected a safe integer:[^\n]+moves=3\.5/);

        await rm(schema);
        await pipeline.export();
        await writeFile(
            map,
            JSON.stringify({
                rules: [{ match: 'custom/**', bundle: 'new-data', phase: 'run' }],
            }),
        );
        const report = await pipeline.export();
        await expect(pipeline.verifyGenerated()).resolves.toEqual(report);
        await expect(
            readFile(join(fixture.directory, 'assets/bundles/old-data/manifest.json')),
        ).rejects.toThrow('ENOENT');
    });

    it('exports direct enum types without an enum workbook', async () => {
        const fixture = await createWorkbookFixture({
            Config: [
                ['id', 'shape'],
                ['string', 'enum:SkillShape'],
                ['ID', 'Shape'],
                ['config.test', 'self'],
            ],
        });
        directories.push(fixture.directory);

        const workbookPath = join(
            fixture.directory,
            'configs',
            'tables',
            'custom',
            'test',
            'Config.xlsx',
        );
        await mkdir(dirname(workbookPath), { recursive: true });
        await rename(fixture.path, workbookPath);
        await writeFile(
            join(fixture.directory, 'configs', 'bundle-map.json'),
            JSON.stringify({
                rules: [{ match: 'custom/**', bundle: 'config-custom', phase: 'run' }],
            }),
            'utf8',
        );
        const schemaPath = join(
            fixture.directory,
            'configs',
            'tables',
            'custom',
            'test',
            'Config.schema.json',
        );
        await mkdir(dirname(schemaPath), { recursive: true });
        await writeFile(
            schemaPath,
            JSON.stringify({
                enums: {
                    SkillShape: {
                        comment: 'Skill hit shape',
                        members: [
                            { key: 'Self', value: 'self', comment: 'Self' },
                            { key: 'Arc', value: 'arc', comment: 'Arc' },
                        ],
                    },
                },
                tables: {
                    'custom.test.Config': {},
                },
            }),
            'utf8',
        );

        const report = await new ConfigPipeline({
            projectRoot: fixture.directory,
        }).export();

        expect(report.generatedFiles).toContain(
            join(fixture.directory, 'assets', 'scripts', 'generated', 'config', 'ConfigEnums.ts'),
        );
    });

    it('exports constant sheets as typed objects and preserves settings metadata', async () => {
        const fixture = await createWorkbookFixture({
            System: [
                ['id', 'kind', 'value', 'description'],
                ['string', 'string', 'string', 'string'],
                ['ID', 'Type', 'Value', 'Description'],
                ['system.duration', 'number', '2.5', 'Seconds'],
                ['system.enabled', 'bool', 'TRUE', 'Toggle'],
                ['system.label', 'string', '42', 'Keep as text'],
                ['system.tiers', 'number[]', '[1,2.5,4]', 'Numeric array'],
                ['system.labels', 'string[]', '["one,two","three"]', 'Text array'],
                ['system.flags', 'bool[]', 'TRUE,FALSE', 'Boolean array'],
                ['system.empty', 'number[]', '', 'Empty array'],
            ],
            Settings: [
                ['id', 'type', 'defaultValue', 'options'],
                ['string', 'string', 'string', 'string[]'],
                ['ID', 'Type', 'Default', 'Options'],
                ['setting.enabled', 'bool', 'TRUE', 'TRUE,FALSE'],
                ['setting.levels', 'number[]', '1,2', '1,2,3'],
            ],
        });
        directories.push(fixture.directory);
        const folder = join(fixture.directory, 'configs/tables/custom/test');
        await mkdir(folder, { recursive: true });
        await rename(fixture.path, join(folder, 'Design.xlsx'));
        await writeFile(
            join(fixture.directory, 'configs/bundle-map.json'),
            JSON.stringify({
                rules: [{ match: 'custom/**', bundle: 'config-custom', phase: 'run' }],
            }),
        );
        const schemaPath = join(folder, 'Design.schema.json');
        const schema = {
            tables: {
                'custom.test.System': { constants: { typeField: 'kind', valueField: 'value' } },
                'custom.test.Settings': {
                    constants: {
                        typeField: 'type',
                        valueField: 'defaultValue',
                        metadata: ['options'],
                    },
                    fields: { defaultValue: { inField: 'options', min: 1 } },
                },
            },
        };
        await writeFile(schemaPath, JSON.stringify(schema));
        const pipeline = new ConfigPipeline({ projectRoot: fixture.directory });
        await pipeline.export();
        const output = join(fixture.directory, 'assets/bundles/config-custom/tables/custom/test');
        expect(JSON.parse(await readFile(join(output, 'System.json'), 'utf8'))).toEqual({
            'system.duration': 2.5,
            'system.enabled': true,
            'system.label': '42',
            'system.tiers': [1, 2.5, 4],
            'system.labels': ['one,two', 'three'],
            'system.flags': [true, false],
            'system.empty': [],
        });
        expect(JSON.parse(await readFile(join(output, 'Settings.json'), 'utf8'))).toEqual({
            'setting.enabled': { defaultValue: true, options: [true, false] },
            'setting.levels': { defaultValue: [1, 2], options: [1, 2, 3] },
        });
        const generated = await readFile(
            join(fixture.directory, 'assets/scripts/generated/config/ConfigTypes.ts'),
            'utf8',
        );
        expect(generated).toContain('readonly "system.duration": number;');
        expect(generated).toContain('readonly "system.enabled": boolean;');
        expect(generated).toContain('readonly "system.label": string;');
        expect(generated).toContain('readonly "system.tiers": readonly number[];');
        expect(generated).toContain('readonly "system.labels": readonly string[];');
        expect(generated).toContain('readonly "system.flags": readonly boolean[];');
        expect(generated).toContain('readonly "system.empty": readonly number[];');
        expect(generated).toContain('readonly "options": readonly boolean[];');
        expect(generated).toContain(
            'readonly "setting.levels": { readonly "defaultValue": readonly number[]; readonly "options": readonly number[]; };',
        );

        schema.tables['custom.test.Settings'].fields.defaultValue.min = 2;
        await writeFile(schemaPath, JSON.stringify(schema));
        await expect(pipeline.check()).rejects.toThrow(/below minimum:[^\n]+defaultValue=1/);
    });

    it('exports simple tables without schema files', async () => {
        const fixture = await createWorkbookFixture({
            Config: [
                ['id', 'value'],
                ['string', 'number'],
                ['ID', 'Value'],
                ['config.test', 1.5],
            ],
        });
        directories.push(fixture.directory);

        const workbookPath = join(
            fixture.directory,
            'configs',
            'tables',
            'custom',
            'test',
            'Config.xlsx',
        );
        await mkdir(dirname(workbookPath), { recursive: true });
        await rename(fixture.path, workbookPath);
        await writeFile(
            join(fixture.directory, 'configs', 'bundle-map.json'),
            JSON.stringify({
                rules: [{ match: 'custom/**', bundle: 'config-custom', phase: 'run' }],
            }),
            'utf8',
        );

        const report = await new ConfigPipeline({
            projectRoot: fixture.directory,
        }).export();

        expect(report.tableCount).toBe(1);
        expect(report.rowCount).toBe(1);
    });
});
