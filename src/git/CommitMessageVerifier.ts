export interface CommitMessageResult {
    readonly ok: boolean;
    readonly code?: string;
}

const TYPES = new Set([
    'feat',
    'fix',
    'refactor',
    'perf',
    'test',
    'docs',
    'build',
    'ci',
    'chore',
    'style',
    'revert',
]);

const VAGUE_SUBJECTS = new Set(['update', 'changes', 'wip', 'fix bug', 'stuff', 'misc']);

export class CommitMessageVerifier {
    private readonly scopes: ReadonlySet<string>;

    public constructor(scopes: readonly string[]) {
        this.scopes = new Set(scopes);
    }

    public validate(message: string): CommitMessageResult {
        const subject = message.split(/\r?\n/, 1)[0] ?? '';
        const match = /^([a-z]+)(?:\(([a-z0-9-]+)\))?(!)?: (.+)$/.exec(subject);
        if (match === null) {
            return { ok: false, code: 'invalid-format' };
        }

        const [, type, scope, , summary] = match;
        if (type === undefined || !TYPES.has(type)) {
            return { ok: false, code: 'invalid-type' };
        }

        if (scope !== undefined && !this.scopes.has(scope)) {
            return { ok: false, code: 'invalid-scope' };
        }

        if (summary === undefined || VAGUE_SUBJECTS.has(summary.trim().toLowerCase())) {
            return { ok: false, code: 'vague-subject' };
        }

        return { ok: true };
    }
}
