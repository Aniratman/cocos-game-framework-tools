export interface SourceFileInput {
    readonly path: string;
    readonly content: string;
}

export interface NamingIssue {
    readonly code: string;
    readonly path: string;
    readonly message: string;
}

export interface NamingReport {
    readonly ok: boolean;
    readonly issues: readonly NamingIssue[];
}

export class NamingVerifier {
    public verify(files: readonly SourceFileInput[]): NamingReport {
        const issues: NamingIssue[] = [];
        for (const file of files) {
            if (!file.path.endsWith('.ts')) {
                continue;
            }

            const baseName = file.path.split(/[\\/]/).at(-1)?.replace(/\.ts$/, '') ?? '';
            const allowedEntryFile = baseName === 'index' || baseName === 'version';
            if (!allowedEntryFile && !/^[A-Z][A-Za-z0-9]*$/.test(baseName)) {
                issues.push({
                    code: 'file-name',
                    path: file.path,
                    message: 'TypeScript 文件必须使用 PascalCase',
                });
            }

            if (/\b(?:interface|class|enum|type)\s+[IET][A-Z]/.test(file.content)) {
                issues.push({
                    code: 'type-prefix',
                    path: file.path,
                    message: '类型声明不得使用 I/E/T 前缀',
                });
            }
        }

        return {
            ok: issues.length === 0,
            issues,
        };
    }
}
