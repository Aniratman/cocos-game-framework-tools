#!/usr/bin/env node
import { resolve } from 'node:path';

import { InstructionGenerator } from '../ai/InstructionGenerator';
import { AssetCodePipeline } from '../asset/AssetCodePipeline';
import { ConfigPipeline } from '../config/ConfigPipeline';
import { CommitMessageVerifier } from '../git/CommitMessageVerifier';
import { ProjectManifestGenerator } from '../project/ProjectManifestGenerator';

import { CommandDispatcher } from './CommandDispatcher';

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

async function main(): Promise<void> {
    const [command, ...args] = process.argv.slice(2);
    if (command === undefined) {
        process.stderr.write(`${usage()}\n`);
        process.exitCode = 1;
        return;
    }

    const dispatcher = new CommandDispatcher();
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
    dispatcher.register('verify:all', async (commandArgs) => {
        const options = parseArgs(commandArgs);
        const root = resolve(options.root ?? process.cwd());
        const config = await new ConfigPipeline({
            projectRoot: root,
        }).check();
        const codes = await new AssetCodePipeline({
            projectRoot: root,
        }).allocate();
        process.stdout.write(
            `Verification passed: ${config.tableCount} tables, ${config.rowCount} rows, ${codes.size} assets\n`,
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
        '  config:check             Validate Excel configuration',
        '  config:export            Generate JSON, types and manifest',
        '  asset:allocate           Generate AssetCodeRegistry.json',
        '  verify:commit-message    Validate a Conventional Commit message',
        '  verify:all               Validate configuration and asset codes',
        '  ai:sync                  Generate Codex, Claude Code and Cursor instructions',
        '  project:generate        Generate project bundle and module manifests',
    ].join('\n');
}

void main().catch((error: unknown) => {
    process.stderr.write(
        `${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`,
    );
    process.exitCode = 1;
});
