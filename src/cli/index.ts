#!/usr/bin/env node
import { watch } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';

import { InstructionGenerator } from '../ai/InstructionGenerator.js';
import { AssetCodePipeline } from '../asset/AssetCodePipeline.js';
import { ConfigPipeline } from '../config/ConfigPipeline.js';
import { ConfigSchemaInitializer } from '../config/ConfigSchemaInitializer.js';
import { CommitMessageVerifier } from '../git/CommitMessageVerifier.js';
import { ProjectManifestGenerator } from '../project/ProjectManifestGenerator.js';
import { ArchitectureVerifier } from '../quality/ArchitectureVerifier.js';
import { NamingVerifier } from '../quality/NamingVerifier.js';
import { loadSourceFiles } from '../quality/SourceFileLoader.js';
import { TypeOnlyImportVerifier } from '../quality/TypeOnlyImportVerifier.js';

import { CommandDispatcher } from './CommandDispatcher.js';

export const CLI_NAME = 'game-framework-tools';

const COMMIT_SCOPES = [
    'kernel',
    'runtime',
    'modules',
    'toolchain',
    'cocos',
    'platform',
    'config',
    'combat',
    'dungeon',
    'ui',
    'wechat',
    'docs',
] as const;

// Keep command registration at the process boundary so handlers stay easy to inspect.
// eslint-disable-next-line max-lines-per-function
async function main(): Promise<void> {
    const [command, ...args] = process.argv.slice(2);
    if (command === '--help' || command === '-h') {
        process.stdout.write(`${usage()}\n`);
        return;
    }
    if (command === undefined) {
        process.stderr.write(`${usage()}\n`);
        process.exitCode = 1;
        return;
    }

    const dispatcher = new CommandDispatcher();
    dispatcher.register('config:schema:init', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const files = await new ConfigSchemaInitializer({
            projectRoot: resolve(options.root ?? process.cwd()),
        }).initialize();
        process.stdout.write(`Config schema: ${files.length} files written\n`);
        return 0;
    });
    dispatcher.register('config:check', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const report = await new ConfigPipeline({
            projectRoot: resolve(options.root ?? process.cwd()),
        }).check();
        process.stdout.write(
            `Config check: ${report.tableCount} tables, ${report.rowCount} rows\n`,
        );
        return 0;
    });
    dispatcher.register('config:export', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const report = await new ConfigPipeline({
            projectRoot: resolve(options.root ?? process.cwd()),
        }).export();
        process.stdout.write(
            `Config export: ${report.tableCount} tables, ${report.rowCount} rows, ${report.generatedFiles.length} files\n`,
        );
        return 0;
    });
    dispatcher.register('config:watch', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const root = resolve(options.root ?? process.cwd());
        const tables = join(root, 'configs', 'tables');
        let timer: NodeJS.Timeout | null = null;
        let pendingExport = Promise.resolve();

        const exportConfig = async (): Promise<void> => {
            try {
                const report = await new ConfigPipeline({
                    projectRoot: root,
                }).export();
                process.stdout.write(
                    `Config export: ${report.tableCount} tables, ${report.rowCount} rows\n`,
                );
            } catch (error: unknown) {
                process.stderr.write(`${formatError(error)}\n`);
            }
        };

        await exportConfig();
        const watcher = watch(tables, { recursive: true }, () => {
            if (timer !== null) {
                clearTimeout(timer);
            }
            timer = setTimeout(() => {
                pendingExport = pendingExport.then(exportConfig);
            }, 200);
        });

        return new Promise<number>((resolveExit) => {
            const stop = (): void => {
                if (timer !== null) {
                    clearTimeout(timer);
                }
                watcher.close();
                resolveExit(0);
            };
            process.once('SIGINT', stop);
            process.once('SIGTERM', stop);
        });
    });
    dispatcher.register('asset:allocate', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const codes = await new AssetCodePipeline({
            projectRoot: resolve(options.root ?? process.cwd()),
        }).allocate();
        process.stdout.write(`Asset codes: ${codes.size} active assets\n`);
        return 0;
    });
    dispatcher.register('verify:commit-message', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const message = options.message ?? process.env.COMMIT_MESSAGE ?? '';
        const verifier = new CommitMessageVerifier(COMMIT_SCOPES);
        const result = verifier.validate(message);
        if (!result.ok) {
            process.stderr.write(`${result.code ?? 'invalid-commit-message'}\n`);
            return 1;
        }
        process.stdout.write('Commit message valid\n');
        return 0;
    });
    dispatcher.register('verify:naming', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const root = resolve(options.root ?? process.cwd());
        const files = await loadSourceFiles(root, ['assets/scripts', 'tools/framework/src']);
        const report = new NamingVerifier().verify(files);
        if (!report.ok) {
            for (const issue of report.issues) {
                process.stderr.write(`${issue.code}: ${issue.path}; ${issue.message}\n`);
            }
            return 1;
        }
        process.stdout.write(`Naming check: ${files.length} files\n`);
        return 0;
    });
    dispatcher.register('verify:architecture', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const root = resolve(options.root ?? process.cwd());
        const files = await loadSourceFiles(root, ['assets/scripts', 'tools/framework/src']);
        const aliases = await readImportAliases(root);
        const report = new ArchitectureVerifier().verify(files, aliases);
        const typeOnlyImports = new TypeOnlyImportVerifier().verify(files);
        if (!report.ok || !typeOnlyImports.ok) {
            for (const issue of [...report.issues, ...typeOnlyImports.issues]) {
                process.stderr.write(`${issue.code}: ${issue.path}; ${issue.message}\n`);
            }
            return 1;
        }
        process.stdout.write(`Architecture check: ${files.length} files\n`);
        return 0;
    });
    dispatcher.register('verify:asset-codes', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const codes = await new AssetCodePipeline({
            projectRoot: resolve(options.root ?? process.cwd()),
        }).verifyGenerated();
        process.stdout.write(`Asset code verification passed: ${codes.size} active assets\n`);
        return 0;
    });
    dispatcher.register('verify:generated', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const root = resolve(options.root ?? process.cwd());
        const config = await verifyGenerated(root);
        process.stdout.write(`Generated configuration verified: ${config.tableCount} tables\n`);
        return 0;
    });
    dispatcher.register('verify:all', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const root = resolve(options.root ?? process.cwd());
        const config = await verifyGenerated(root);
        const codes = await new AssetCodePipeline({
            projectRoot: root,
        }).verifyGenerated();
        const files = await loadSourceFiles(root, ['assets/scripts', 'tools/framework/src']);
        const naming = new NamingVerifier().verify(files);
        const architecture = new ArchitectureVerifier().verify(
            files,
            await readImportAliases(root),
        );
        const typeOnlyImports = new TypeOnlyImportVerifier().verify(files);
        if (!naming.ok || !architecture.ok || !typeOnlyImports.ok) {
            for (const issue of [
                ...naming.issues,
                ...architecture.issues,
                ...typeOnlyImports.issues,
            ]) {
                process.stderr.write(`${issue.code}: ${issue.path}; ${issue.message}\n`);
            }
            return 1;
        }
        process.stdout.write(
            `Verification passed: ${config.tableCount} tables, ${config.rowCount} rows, ${codes.size} assets, ${files.length} source files\n`,
        );
        return 0;
    });
    dispatcher.register('ai:sync', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const root = resolve(options.root ?? process.cwd());
        const files = await new InstructionGenerator().write(root);
        process.stdout.write(`AI instructions: ${files.length} files synchronized\n`);
        return 0;
    });
    dispatcher.register('project:generate', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const root = resolve(options.root ?? process.cwd());
        const files = await new ProjectManifestGenerator({
            projectRoot: root,
        }).write();
        process.stdout.write(`Project manifest: ${files.length} files generated\n`);
        return 0;
    });

    process.exitCode = await dispatcher.dispatch(command, args);
}

async function readImportAliases(root: string): Promise<Readonly<Record<string, string>>> {
    const importMap: unknown = JSON.parse(await readFile(join(root, 'import-map.json'), 'utf8'));
    if (
        typeof importMap !== 'object' ||
        importMap === null ||
        !('imports' in importMap) ||
        typeof importMap.imports !== 'object' ||
        importMap.imports === null
    ) {
        throw new Error('Invalid project import map');
    }
    return Object.fromEntries(
        Object.entries(importMap.imports).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
        ),
    );
}

async function verifyGenerated(projectRoot: string) {
    const [config] = await Promise.all([
        new ConfigPipeline({ projectRoot }).verifyGenerated(),
        new ProjectManifestGenerator({ projectRoot }).verifyGenerated(),
    ]);
    return config;
}

function parseArgs(args: readonly string[]): Readonly<Record<string, string>> {
    const options: Record<string, string> = {};
    for (let index = 0; index < args.length; index += 1) {
        const arg = args[index];
        if (arg === undefined || !arg.startsWith('--')) {
            continue;
        }

        const key = arg.slice(2);
        const next = args[index + 1];
        if (next !== undefined && !next.startsWith('--')) {
            options[key] = next;
            index += 1;
        } else {
            options[key] = 'true';
        }
    }
    return options;
}

function usage(): string {
    return [
        'Usage: game-framework-tools <command> [options]',
        '',
        'Commands:',
        '  config:schema:init       Create missing schema skeletons',
        '  config:check             Validate Excel configuration',
        '  config:export            Generate JSON, types and manifest',
        '  config:watch             Re-export configuration when Excel files change',
        '  asset:allocate           Generate AssetCodeRegistry.json',
        '  verify:commit-message    Validate a Conventional Commit message',
        '  verify:naming            Validate TypeScript file and type naming',
        '  verify:architecture      Validate module and platform boundaries',
        '  verify:asset-codes       Verify the generated asset code registry',
        '  verify:generated         Verify generated Excel and project manifest outputs',
        '  verify:all               Validate configuration, naming, architecture and asset codes',
        '  ai:sync                  Generate Codex, Claude Code and Cursor instructions',
        '  project:generate        Generate project bundle and module manifests',
    ].join('\n');
}

void main().catch((error: unknown) => {
    process.stderr.write(`${formatError(error)}\n`);
    process.exitCode = 1;
});

function formatError(error: unknown): string {
    return error instanceof Error ? (error.stack ?? error.message) : String(error);
}
