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
            'schema',
            'Config.schema.json',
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
        await rm(retiredTablePath);

        await writeFile(tablePath, 'stale', 'utf8');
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
        failRename.mockReset();

        await rm(dirname(typesPath), { recursive: true });
        await writeFile(dirname(typesPath), 'blocked output directory', 'utf8');
        await expect(pipeline.export()).rejects.toThrow();
        await expect(readFile(tablePath, 'utf8')).resolves.toBe('stale');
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
            'schema',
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
