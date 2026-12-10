import { describe, expect, it } from 'vitest';

import { CommandDispatcher } from '../../src/cli/CommandDispatcher';

describe('命令分发', () => {
    it('传递参数并返回处理器退出码', async () => {
        const dispatcher = new CommandDispatcher();
        dispatcher.register('config:check', async (args) => (args[0] === '--root' ? 0 : 1));

        await expect(dispatcher.dispatch('config:check', ['--root', '.'])).resolves.toBe(0);
        await expect(dispatcher.dispatch('missing')).resolves.toBe(1);
    });
});
