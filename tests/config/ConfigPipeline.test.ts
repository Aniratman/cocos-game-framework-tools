import { mkdir, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ConfigPipeline } from '../../src/config/ConfigPipeline';
import { createWorkbookFixture, removeWorkbookFixture } from '../support/WorkbookFixture';

const directories: string[] = [];

afterEach(async () => {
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

        const report = await new ConfigPipeline({
            projectRoot: fixture.directory,
        }).export();

        expect(report.generatedFiles).toContain(
            join(
                fixture.directory,
                'assets',
                'bundles',
                'config-custom',
                'tables',
                'custom',
                'test',
                'Config.json',
            ),
        );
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
