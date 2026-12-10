import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { ProjectManifestGenerator } from '../../src/project/ProjectManifestGenerator';

const directories: string[] = [];
const projectRoot = resolve(import.meta.dirname, '../../../..');

afterEach(async () => {
    await Promise.all(
        directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })),
    );
});

describe('Project manifest generator', () => {
    it('generates bundle policy and module metadata from one project manifest', async () => {
        const directory = await mkdtemp(join(tmpdir(), 'framework-project-manifest-'));
        directories.push(directory);
        await mkdir(join(directory, 'configs'), { recursive: true });
        await writeFile(
            join(directory, 'configs', 'project-manifest.json'),
            JSON.stringify({
                bundles: [
                    { name: 'config-common', phase: 'boot' },
                    { name: 'arpg-world', phase: 'run' },
                ],
                modules: [
                    {
                        id: 'app-lifecycle',
                        version: '0.1.0',
                        dependencies: [],
                    },
                    {
                        id: 'input',
                        version: '0.1.0',
                        dependencies: ['app-lifecycle'],
                    },
                ],
            }),
            'utf8',
        );

        const generator = new ProjectManifestGenerator({
            projectRoot: directory,
        });
        await expect(generator.verifyGenerated()).rejects.toThrow(/Missing.*ProjectManifest\.ts/);
        const files = await generator.write();
        await expect(generator.verifyGenerated()).resolves.toEqual(files);
        const output = await readFile(
            join(directory, 'assets/scripts/generated/project/ProjectManifest.ts'),
            'utf8',
        );

        expect(files).toHaveLength(1);
        expect(output).toContain('"config-common"');
        expect(output).toContain('"app-lifecycle"');
        expect(output).toContain('"input"');
        const [target] = files;
        expect(target).toBeDefined();
        if (target !== undefined) {
            await writeFile(target, 'stale', 'utf8');
            await expect(generator.verifyGenerated()).rejects.toThrow(/Stale.*ProjectManifest\.ts/);
            await expect(readFile(target, 'utf8')).resolves.toBe('stale');
        }
    });

    it('keeps the committed generated manifest synchronized with project config', async () => {
        const targets = await new ProjectManifestGenerator({
            projectRoot,
        }).generate();

        for (const target of targets) {
            await expect(readFile(join(projectRoot, target.path), 'utf8')).resolves.toBe(
                target.content,
            );
        }
    });
});
