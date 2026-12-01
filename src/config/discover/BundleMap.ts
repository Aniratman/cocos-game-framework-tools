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

export function parseBundleMapConfig(value: unknown): BundleMapConfig {
    if (!isRecord(value)) {
        throw new Error('Bundle map must be an object');
    }

    const rulesValue = value.rules;
    if (!Array.isArray(rulesValue) || rulesValue.length === 0) {
        throw new Error('Bundle map must contain at least one rule');
    }

    const rules = rulesValue.map((rule, index) => {
        if (!isRecord(rule)) {
            throw new Error(`Bundle rule ${index} must be an object`);
        }

        return {
            match: readString(rule, 'match', index),
            bundle: readString(rule, 'bundle', index),
            phase: readString(rule, 'phase', index),
        };
    });

    return {
        rules,
    };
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

function isRecord(value: unknown): value is Readonly<Record<string, unknown>> {
    return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readString(
    record: Readonly<Record<string, unknown>>,
    field: string,
    ruleIndex: number,
): string {
    const value = record[field];
    if (typeof value !== 'string' || value.length === 0) {
        throw new Error(`Bundle rule ${ruleIndex} field ${field} must be a non-empty string`);
    }

    return value;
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
