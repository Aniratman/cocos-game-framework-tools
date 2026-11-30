export interface BundleRule {
    readonly match: string;
    readonly bundle: string;
    readonly phase: string;
}

export interface BundleMapConfig {
    readonly rules: readonly BundleRule[];
}

export interface BundleResolution {
    readonly bundle: string;
    readonly phase: string;
}

export class BundleMap {
    public constructor(private readonly config: BundleMapConfig) {}

    public resolve(namespace: string): BundleResolution {
        const path = namespace.replaceAll('\\', '/');
        const candidates = this.config.rules
            .map((rule, index) => ({
                rule,
                index,
                specificity: specificity(rule.match),
                matches: matchesRule(path, rule.match),
            }))
            .filter((candidate) => candidate.matches)
            .sort(
                (left, right) => right.specificity - left.specificity || left.index - right.index,
            );

        const match = candidates[0]?.rule;
        if (match === undefined) {
            throw new Error(`没有匹配的 Bundle 规则：${namespace}`);
        }

        return {
            bundle: match.bundle,
            phase: match.phase,
        };
    }
}

function specificity(pattern: string): number {
    return pattern
        .split('/')
        .filter((segment) => segment.length > 0 && !segment.includes('*'))
        .join('/').length;
}

function matchesRule(path: string, pattern: string): boolean {
    const escaped = pattern
        .split('*')
        .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&'))
        .join('[^/]*');
    return new RegExp(`^${escaped}$`).test(path);
}
