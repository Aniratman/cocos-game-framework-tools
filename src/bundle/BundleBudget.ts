export interface BundleInventory {
    readonly main: number;
    readonly subpackages: ReadonlyMap<string, number>;
    readonly duplicates: readonly string[];
}

export interface BundleIssue {
    readonly code: string;
    readonly message: string;
}

export interface BundleReport {
    readonly ok: boolean;
    readonly issues: readonly BundleIssue[];
}

export interface MiniGameBudget {
    readonly main: number;
    readonly subpackage: number;
    readonly total: number;
    readonly subpackages?: ReadonlyMap<string, number>;
}

export function checkBundleBudget(
    inventory: BundleInventory,
    budget: number | MiniGameBudget,
): BundleReport {
    const mainLimit = typeof budget === 'number' ? budget : budget.main;
    const issues: BundleIssue[] = [];
    if (inventory.main > mainLimit) {
        issues.push({
            code: 'main-package-over-budget',
            message: `主包 ${inventory.main} 字节超过预算 ${mainLimit} 字节`,
        });
    }

    if (typeof budget !== 'number') {
        let total = inventory.main;
        for (const [name, bytes] of inventory.subpackages) {
            total += bytes;
            const limit = Math.min(
                budget.subpackage,
                budget.subpackages?.get(name) ?? budget.subpackage,
            );
            if (bytes > limit) {
                issues.push({
                    code: 'subpackage-over-budget',
                    message: `Subpackage ${name} uses ${bytes} bytes (budget ${limit})`,
                });
            }
        }
        if (total > budget.total) {
            issues.push({
                code: 'total-package-over-budget',
                message: `Packages use ${total} bytes (budget ${budget.total})`,
            });
        }
    }

    for (const duplicate of inventory.duplicates) {
        issues.push({
            code: 'duplicate-asset',
            message: `发现重复资源：${duplicate}`,
        });
    }

    return {
        ok: issues.length === 0,
        issues,
    };
}
