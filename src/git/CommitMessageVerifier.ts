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
const GIT_TRAILER =
    /^(?:(?:Signed-off|Co-authored|Reviewed|Acked|Tested|Reported|Suggested)-by|Refs|Fixes|Closes):\s/iu;

export class CommitMessageVerifier {
    private readonly scopes: ReadonlySet<string>;

    public constructor(scopes: readonly string[]) {
        this.scopes = new Set(scopes);
    }

    public validate(message: string): CommitMessageResult {
        const [subject = '', ...bodyLines] = message.split(/\r?\n/);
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

        const normalizedSummary = summary?.trim().toLowerCase();
        if (!normalizedSummary || VAGUE_SUBJECTS.has(normalizedSummary)) {
            return { ok: false, code: 'vague-subject' };
        }

        const body = bodyLines
            .filter((line) => !GIT_TRAILER.test(line))
            .join('\n')
            .trim();
        if (body !== '' && !/\p{Script=Han}/u.test(body)) {
            return { ok: false, code: 'body-must-be-chinese' };
        }

        return { ok: true };
    }
}
