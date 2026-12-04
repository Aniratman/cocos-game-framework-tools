import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ConfigSchemaLoader } from '../../src/config/discover/ConfigSchemaLoader';

const temporaryRoots: string[] = [];

afterEach(async () => {
    await Promise.all(
        temporaryRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
    );
});

describe('配置 Schema 加载器', () => {
    it('按路径稳定加载 schema/ 下的文档', async () => {
        const root = await createRoot();
        const schemaRoot = join(root, 'arpg', 'schema');
        await mkdir(schemaRoot, { recursive: true });
        await writeFile(
            join(schemaRoot, 'Combat.schema.json'),
            JSON.stringify({
                tables: {
                    'arpg.combat.Skill': {
                        fields: {
                            shape: { enum: ['arc', 'line'] },
                        },
                    },
                },
            }),
        );

        const loaded = await new ConfigSchemaLoader().load(root);

        expect(Object.keys(loaded.tables)).toEqual(['arpg.combat.Skill']);
        expect(loaded.tables['arpg.combat.Skill']?.fields?.shape?.enum).toEqual(['arc', 'line']);
    });

    it('loads enum definitions from schema configuration', async () => {
        const root = await createRoot();
        const schemaRoot = join(root, 'arpg', 'schema');
        await mkdir(schemaRoot, { recursive: true });
        await writeFile(
            join(schemaRoot, 'Combat.schema.json'),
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
                    'arpg.combat.Skill': {},
                },
            }),
        );

        const loaded = await new ConfigSchemaLoader().load(root);

        expect(loaded.enums.SkillShape?.members).toHaveLength(2);
        expect(loaded.enums.SkillShape?.members[1]?.value).toBe('arc');
    });

    it('拒绝重复声明同一张表的 Schema', async () => {
        const root = await createRoot();
        const schemaRoot = join(root, 'schema');
        await mkdir(schemaRoot, { recursive: true });
        const document = JSON.stringify({
            tables: {
                'shared.config.System': {
                    fields: {},
                },
            },
        });
        await writeFile(join(schemaRoot, 'A.schema.json'), document);
        await writeFile(join(schemaRoot, 'B.schema.json'), document);

        await expect(new ConfigSchemaLoader().load(root)).rejects.toThrow(
            'Duplicate config schema table: shared.config.System',
        );
    });
});

async function createRoot(): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), 'config-schema-'));
    temporaryRoots.push(root);
    return root;
}
