import { posix } from 'node:path';

import ts from 'typescript';

import type { ArchitectureIssue } from './ArchitectureVerifier';
import type { SourceFileInput } from './NamingVerifier';

export function isFeatureDomainPath(path: string): boolean {
    return /(?:^|\/)features\/[^/]+\/domain\//u.test(path);
}

export function verifyImportGraph(
    files: readonly SourceFileInput[],
    aliases: Readonly<Record<string, string>>,
): ArchitectureIssue[] {
    const issues: ArchitectureIssue[] = [];
    const paths = new Set(files.map((file) => file.path.replaceAll('\\', '/')));
    const graph = new Map<string, string[]>();
    for (const file of files) {
        const normalized = file.path.replaceAll('\\', '/');
        const source = ts.createSourceFile(normalized, file.content, ts.ScriptTarget.Latest, true);
        const dependencies: string[] = [];
        graph.set(normalized, dependencies);
        let adapterImport: string | undefined;
        for (const statement of source.statements) {
            if (!ts.isImportDeclaration(statement) && !ts.isExportDeclaration(statement)) {
                continue;
            }
            const specifier = statement.moduleSpecifier;
            if (specifier === undefined || !ts.isStringLiteral(specifier)) {
                continue;
            }
            const target = resolveSource(normalized, specifier.text, aliases, paths);
            if (target === undefined) {
                continue;
            }
            if (isFeatureDomainPath(normalized) && /(?:^|\/)framework\/adapters\//u.test(target)) {
                adapterImport ??= target;
            }
            if (isCrossBoundaryDeepImport(normalized, target)) {
                issues.push({
                    code: 'deep-module-import',
                    path: normalized,
                    message: `Use the public entry point for ${target}`,
                });
            }
            if (!isTypeOnly(statement)) {
                dependencies.push(target);
            }
        }
        if (adapterImport !== undefined) {
            issues.push({
                code: 'domain-cocos-import',
                path: normalized,
                message: `Feature domain code cannot depend on adapter ${adapterImport}`,
            });
        }
    }
    return issues.concat(findCycles(graph));
}

function resolveSource(
    source: string,
    specifier: string,
    aliases: Readonly<Record<string, string>>,
    files: ReadonlySet<string>,
): string | undefined {
    const path = specifier.startsWith('.')
        ? posix.join(posix.dirname(source), specifier)
        : aliases[specifier];
    if (path === undefined) {
        return undefined;
    }
    const normalized = posix.normalize(path);
    return [
        normalized,
        normalized.replace(/\.js$/u, '.ts'),
        `${normalized}.ts`,
        `${normalized}/index.ts`,
    ].find((candidate) => files.has(candidate));
}

function isCrossBoundaryDeepImport(source: string, target: string): boolean {
    const moduleRoot = target.match(/^(.+\/framework\/modules\/[^/]+)\//u)?.[1];
    if (moduleRoot !== undefined) {
        return !source.startsWith(`${moduleRoot}/`) && target !== `${moduleRoot}/index.ts`;
    }
    const sourceFeature = source.match(/^(.+\/features\/[^/]+)\//u)?.[1];
    const targetFeature = target.match(/^(.+\/features\/[^/]+)\//u)?.[1];
    return (
        sourceFeature !== undefined &&
        targetFeature !== undefined &&
        sourceFeature !== targetFeature &&
        target !== `${targetFeature}/index.ts`
    );
}

function isTypeOnly(statement: ts.ImportDeclaration | ts.ExportDeclaration): boolean {
    if (ts.isExportDeclaration(statement)) {
        return (
            statement.isTypeOnly ||
            (statement.exportClause !== undefined &&
                ts.isNamedExports(statement.exportClause) &&
                statement.exportClause.elements.length > 0 &&
                statement.exportClause.elements.every((element) => element.isTypeOnly))
        );
    }
    const clause = statement.importClause;
    const bindings = clause?.namedBindings;
    return (
        clause?.isTypeOnly === true ||
        (clause?.name === undefined &&
            bindings !== undefined &&
            ts.isNamedImports(bindings) &&
            bindings.elements.length > 0 &&
            bindings.elements.every((element) => element.isTypeOnly))
    );
}

function findCycles(graph: ReadonlyMap<string, readonly string[]>): ArchitectureIssue[] {
    const issues: ArchitectureIssue[] = [];
    const visited = new Set<string>();
    const active = new Set<string>();
    const chain: string[] = [];
    const visit = (path: string): void => {
        if (active.has(path)) {
            const cycle = [...chain.slice(chain.indexOf(path)), path];
            issues.push({ code: 'runtime-import-cycle', path, message: cycle.join(' -> ') });
            return;
        }
        if (visited.has(path)) {
            return;
        }
        visited.add(path);
        active.add(path);
        chain.push(path);
        for (const next of graph.get(path) ?? []) {
            visit(next);
        }
        chain.pop();
        active.delete(path);
    };
    for (const path of graph.keys()) {
        visit(path);
    }
    return issues;
}
