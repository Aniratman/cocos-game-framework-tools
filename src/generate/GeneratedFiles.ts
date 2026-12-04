import { randomUUID } from 'node:crypto';
import {
    constants,
    copyFile,
    lstat,
    mkdir,
    readFile,
    rename,
    rm,
    writeFile,
} from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface GeneratedFile {
    readonly path: string;
    readonly content: string;
}

interface StagedFile {
    readonly path: string;
    readonly temporaryPath: string;
    readonly backupPath: string | undefined;
}

export async function verifyGeneratedFiles(
    files: readonly GeneratedFile[],
    regenerate: string,
): Promise<readonly string[]> {
    const issues: string[] = [];
    for (const file of files) {
        try {
            const content = await readFile(file.path, 'utf8');
            if (content.replaceAll('\r\n', '\n') !== file.content) {
                issues.push(`Stale generated file: ${file.path}`);
            }
        } catch (error: unknown) {
            if (!isMissing(error)) {
                throw error;
            }
            issues.push(`Missing generated file: ${file.path}`);
        }
    }
    if (issues.length > 0) {
        throw new Error(`${issues.join('\n')}\nRegenerate with ${regenerate}`);
    }
    return files.map((file) => file.path);
}

export async function writeGeneratedFiles(files: readonly GeneratedFile[]): Promise<void> {
    const staged: StagedFile[] = [];
    const promoted: StagedFile[] = [];
    const retainedBackups = new Set<string>();
    try {
        for (const file of files) {
            await mkdir(dirname(file.path), { recursive: true });
            const existing = await lstat(file.path).catch((error: unknown) => {
                if (!isMissing(error)) {
                    throw error;
                }
                return undefined;
            });
            if (existing !== undefined && !existing.isFile()) {
                throw new Error(`Generated output is not a regular file: ${file.path}`);
            }
            const temporaryPath = join(dirname(file.path), `.generated-${randomUUID()}.tmp`);
            const backupPath = existing === undefined ? undefined : `${temporaryPath}.bak`;
            staged.push({ path: file.path, temporaryPath, backupPath });
            await writeFile(temporaryPath, file.content, { encoding: 'utf8', flag: 'wx' });
            if (backupPath !== undefined) {
                await copyFile(file.path, backupPath, constants.COPYFILE_EXCL);
            }
        }

        for (const file of staged) {
            await rename(file.temporaryPath, file.path);
            promoted.push(file);
        }
    } catch (error: unknown) {
        const rollbackErrors = await restoreGeneratedFiles(promoted, retainedBackups);
        if (rollbackErrors.length > 0) {
            throw new AggregateError([error, ...rollbackErrors], 'Generated file rollback failed');
        }
        throw error;
    } finally {
        await Promise.all(
            staged.flatMap(({ temporaryPath, backupPath }) => {
                const paths = [temporaryPath];
                if (backupPath !== undefined && !retainedBackups.has(backupPath)) {
                    paths.push(backupPath);
                }
                return paths.map((path) => rm(path, { force: true }));
            }),
        );
    }
}

async function restoreGeneratedFiles(
    files: StagedFile[],
    retainedBackups: Set<string>,
): Promise<readonly Error[]> {
    const errors: Error[] = [];
    for (const { path, backupPath } of files.reverse()) {
        try {
            if (backupPath === undefined) {
                await rm(path);
            } else {
                await rename(backupPath, path);
            }
        } catch (cause: unknown) {
            if (backupPath !== undefined) {
                retainedBackups.add(backupPath);
            }
            const backup = backupPath === undefined ? '' : ` (backup: ${backupPath})`;
            errors.push(new Error(`Failed to restore ${path}${backup}`, { cause }));
        }
    }
    return errors;
}

function isMissing(error: unknown): boolean {
    return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
