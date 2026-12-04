import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ConfigSchemaInitializer } from '../../src/config/ConfigSchemaInitializer';
import { createWorkbookFixture, removeWorkbookFixture } from '../support/WorkbookFixture';

const directories: string[] = [];

afterEach(async () => {
    await Promise.all(directories.splice(0).map(removeWorkbookFixture));
});

describe('Config schema initializer', () => {
    it('creates missing schema skeletons and leaves existing files unchanged', async () => {
        const fixture = await createWorkbookFixture({
            Skill: [
                ['id', 'damage'],
                ['string', 'number'],
                ['ID', 'Damage'],
                ['skill.slash', 10],
            ],
            Buff: [
                ['id', 'duration'],
                ['string', 'number'],
                ['ID', 'Duration'],
                ['buff.burn', 3],
            ],
        });
        directories.push(fixture.directory);

        const workbookPath = join(
            fixture.directory,
            'configs',
            'tables',
            'arpg',
            'combat',
            'Combat.xlsx',
        );
        await mkdir(dirname(workbookPath), { recursive: true });
        await rename(fixture.path, workbookPath);

        const initializer = new ConfigSchemaInitializer({
            projectRoot: fixture.directory,
        });
        const created = await initializer.initialize();
        const schemaPath = join(
            fixture.directory,
            'configs',
            'tables',
            'arpg',
            'schema',
            'Combat.schema.json',
        );
        const content = JSON.parse(await readFile(schemaPath, 'utf8')) as {
            readonly tables: Readonly<Record<string, unknown>>;
        };

        expect(created).toEqual([schemaPath]);
        expect(Object.keys(content.tables)).toEqual(['arpg.combat.Skill', 'arpg.combat.Buff']);
        expect(await initializer.initialize()).toEqual([]);
    });

    it('adds inferred enum members to an existing schema', async () => {
        const fixture = await createWorkbookFixture({
            Skill: [
                ['id', 'shape'],
                ['string', 'enum:SkillShape'],
                ['技能 ID', '作用形状'],
                ['skill.a', 'self'],
                ['skill.b', 'arc'],
                ['skill.c', 'self'],
            ],
        });
        directories.push(fixture.directory);

        const workbookPath = join(
            fixture.directory,
            'configs',
            'tables',
            'arpg',
            'combat',
            'Combat.xlsx',
        );
        await mkdir(dirname(workbookPath), { recursive: true });
        await rename(fixture.path, workbookPath);
        const schemaPath = join(
            fixture.directory,
            'configs',
            'tables',
            'arpg',
            'schema',
            'Combat.schema.json',
        );
        await mkdir(dirname(schemaPath), { recursive: true });
        await writeFile(
            schemaPath,
            JSON.stringify({
                enums: {},
                tables: {
                    'arpg.combat.Skill': {},
                },
            }),
            'utf8',
        );

        const initializer = new ConfigSchemaInitializer({
            projectRoot: fixture.directory,
        });

        expect(await initializer.initialize()).toEqual([schemaPath]);
        const content = JSON.parse(await readFile(schemaPath, 'utf8')) as {
            readonly enums: {
                readonly SkillShape?: {
                    readonly comment: string;
                    readonly members: readonly {
                        readonly key: string;
                        readonly value: string;
                    }[];
                };
            };
        };

        expect(content.enums.SkillShape?.comment).toBe('作用形状');
        expect(content.enums.SkillShape?.members).toEqual([
            { key: 'Self', value: 'self', comment: '' },
            { key: 'Arc', value: 'arc', comment: '' },
        ]);
        expect(await initializer.initialize()).toEqual([]);
    });
});
