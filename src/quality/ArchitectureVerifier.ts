import { isFeatureDomainPath, verifyImportGraph } from './ImportGraph';
import type { SourceFileInput } from './NamingVerifier';

export interface ArchitectureIssue {
    readonly code: string;
    readonly path: string;
    readonly message: string;
}

export interface ArchitectureReport {
    readonly ok: boolean;
    readonly issues: readonly ArchitectureIssue[];
}

const DEEP_MODULE_IMPORT =
    /(?:from\s+|import\s*\()(['"])@framework\/modules\/|^\s*import\s+(['"])@framework\/modules\//mu;
const DB_IMPORT = /(?:from\s+|import\s*\()(['"])db:\/\/|^\s*import\s+(['"])db:\/\//mu;
const DOMAIN_COCOS_IMPORT =
    /(?:from\s+|import(?:\s*\(\s*|\s*))(['"])(?:cc(?:\/[^'"]*)?|@framework\/(?:cocos|platform|web|wechat|bytedance)(?:\/[^'"]*)?)\1/u;
const DIRECT_WECHAT_ACCESS = /\bwx\s*\./;
const DIRECT_BYTEDANCE_ACCESS = /\btt\s*\./;

export class ArchitectureVerifier {
    public verify(
        files: readonly SourceFileInput[],
        aliases: Readonly<Record<string, string>> = {},
    ): ArchitectureReport {
        const issues = verifyImportGraph(files, aliases);
        const domainAdapterPaths = new Set(
            issues.filter(({ code }) => code === 'domain-cocos-import').map(({ path }) => path),
        );
        for (const file of files) {
            const normalized = file.path.replaceAll('\\', '/');
            if (DEEP_MODULE_IMPORT.test(file.content)) {
                issues.push({
                    code: 'deep-module-import',
                    path: normalized,
                    message: 'Framework modules must be imported through public aliases',
                });
            }
            if (DB_IMPORT.test(file.content)) {
                issues.push({
                    code: 'db-import',
                    path: normalized,
                    message: 'Static db:// imports are forbidden',
                });
            }
            if (
                isFeatureDomainPath(normalized) &&
                !domainAdapterPaths.has(normalized) &&
                DOMAIN_COCOS_IMPORT.test(file.content)
            ) {
                issues.push({
                    code: 'domain-cocos-import',
                    path: normalized,
                    message: 'Feature domain code must not import Cocos or platform adapters',
                });
            }
            if (
                !normalized.includes('/framework/adapters/platform/wechat/') &&
                DIRECT_WECHAT_ACCESS.test(file.content)
            ) {
                issues.push({
                    code: 'direct-wechat-access',
                    path: normalized,
                    message: 'wx API access is only allowed in the WeChat adapter',
                });
            }
            if (
                !normalized.includes('/framework/adapters/platform/bytedance/') &&
                DIRECT_BYTEDANCE_ACCESS.test(file.content)
            ) {
                issues.push({
                    code: 'direct-bytedance-access',
                    path: normalized,
                    message: 'tt API access is only allowed in the ByteDance adapter',
                });
            }
        }

        return {
            ok: issues.length === 0,
            issues,
        };
    }
}
