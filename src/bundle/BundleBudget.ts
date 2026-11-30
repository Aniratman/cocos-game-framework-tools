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

export function checkBundleBudget(inventory: BundleInventory, mainLimit: number): BundleReport {
    const issues: BundleIssue[] = [];
    if (inventory.main > mainLimit) {
        issues.push({
            code: 'main-package-over-budget',
            message: `主包 ${inventory.main} 字节超过预算 ${mainLimit} 字节`,
        });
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
