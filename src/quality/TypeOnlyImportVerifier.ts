import ts from 'typescript';

import type { SourceFileInput } from './NamingVerifier.js';

export interface TypeOnlyImportIssue {
    readonly code: string;
    readonly path: string;
    readonly message: string;
}

export interface TypeOnlyImportReport {
    readonly ok: boolean;
    readonly issues: readonly TypeOnlyImportIssue[];
}

export class TypeOnlyImportVerifier {
    public verify(files: readonly SourceFileInput[]): TypeOnlyImportReport {
        const issues: TypeOnlyImportIssue[] = [];
        for (const file of files) {
            const source = ts.createSourceFile(
                file.path,
                file.content,
                ts.ScriptTarget.Latest,
                true,
                ts.ScriptKind.TS,
            );
            const bindings = collectTypeOnlyBindings(source);
            if (bindings.size === 0) {
                continue;
            }

            const visit = (node: ts.Node): void => {
                if (
                    ts.isIdentifier(node) &&
                    bindings.has(node.text) &&
                    !isNonRuntimeReference(node) &&
                    !isTypeOnlyContext(node)
                ) {
                    const { line, character } = source.getLineAndCharacterOfPosition(
                        node.getStart(source),
                    );
                    issues.push({
                        code: 'type-only-runtime-use',
                        path: file.path,
                        message: `${node.text} is imported as type-only but used at ${line + 1}:${character + 1}`,
                    });
                }
                ts.forEachChild(node, visit);
            };
            visit(source);
        }

        return {
            ok: issues.length === 0,
            issues,
        };
    }
}

function collectTypeOnlyBindings(source: ts.SourceFile): ReadonlySet<string> {
    const bindings = new Set<string>();
    const visit = (node: ts.Node): void => {
        if (ts.isImportDeclaration(node) && node.importClause !== undefined) {
            const clause = node.importClause;
            if (clause.isTypeOnly) {
                addBindingName(bindings, clause.name);
                if (clause.namedBindings !== undefined) {
                    if (ts.isNamespaceImport(clause.namedBindings)) {
                        bindings.add(clause.namedBindings.name.text);
                    } else {
                        for (const element of clause.namedBindings.elements) {
                            bindings.add(element.name.text);
                        }
                    }
                }
            } else if (
                clause.namedBindings !== undefined &&
                ts.isNamedImports(clause.namedBindings)
            ) {
                for (const element of clause.namedBindings.elements) {
                    if (element.isTypeOnly) {
                        bindings.add(element.name.text);
                    }
                }
            }
        }
        ts.forEachChild(node, visit);
    };
    visit(source);
    return bindings;
}

function addBindingName(bindings: Set<string>, name: ts.Identifier | undefined): void {
    if (name !== undefined) {
        bindings.add(name.text);
    }
}

function isNonRuntimeReference(node: ts.Identifier): boolean {
    const parent = node.parent;
    if (
        ts.isImportDeclaration(parent) ||
        ts.isImportClause(parent) ||
        ts.isImportSpecifier(parent) ||
        ts.isNamespaceImport(parent)
    ) {
        return true;
    }
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) {
        return true;
    }
    if (
        (ts.isPropertyAssignment(parent) ||
            ts.isMethodDeclaration(parent) ||
            ts.isPropertyDeclaration(parent)) &&
        parent.name === node
    ) {
        return true;
    }
    return (
        (ts.isVariableDeclaration(parent) ||
            ts.isParameter(parent) ||
            ts.isFunctionDeclaration(parent) ||
            ts.isFunctionExpression(parent) ||
            ts.isClassDeclaration(parent) ||
            ts.isClassExpression(parent) ||
            ts.isInterfaceDeclaration(parent) ||
            ts.isTypeAliasDeclaration(parent) ||
            ts.isBindingElement(parent)) &&
        parent.name === node
    );
}

function isTypeOnlyContext(node: ts.Node): boolean {
    let current = node.parent;
    while (current !== undefined) {
        if (ts.isImportDeclaration(current)) {
            return true;
        }
        if (ts.isExportDeclaration(current)) {
            return current.isTypeOnly;
        }
        if (ts.isExportSpecifier(current) && current.isTypeOnly) {
            return true;
        }
        if (ts.isTypeNode(current)) {
            return true;
        }
        if (ts.isExpressionWithTypeArguments(current) && ts.isHeritageClause(current.parent)) {
            if (current.parent.token === ts.SyntaxKind.ImplementsKeyword) {
                return true;
            }
            if (ts.isInterfaceDeclaration(current.parent.parent)) {
                return true;
            }
        }
        if (ts.isStatement(current) || ts.isSourceFile(current)) {
            return false;
        }
        current = current.parent;
    }
    return false;
}
