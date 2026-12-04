import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';

export interface InstructionTarget {
    readonly path: string;
    readonly content: string;
}

const CORE_RULES = `## 强制规则

- 禁止 any，未知数据先使用 unknown 并显式收窄。
- TypeScript 使用 4 个空格，禁止 Tab，统一通过 ESLint 与 Prettier 校验。
- ESLint 必须保持零错误、零警告，提交前执行 \`npm run lint\`。
- Creator 资产脚本通过项目 import map 使用 \`@framework/kernel\` 这类显式模块别名，禁止通配别名、深层模块路径和 \`db://\` 静态导入。
- 项目依赖统一从仓库根目录通过 npm workspace 安装，禁止在 \`assets\` 目录下生成 \`node_modules\`。
- Excel 是唯一玩法数据源，业务数值不得写入运行时逻辑。
- 功能模块只依赖公开端口，禁止跨功能深导入和循环依赖。
- Cocos 高频节点必须从对象池获取，战斗中禁止反复实例化。
- 平台适配器必须按 Cocos 运行时平台选择；微信通过 @framework/wechat 访问 wx，抖音小游戏通过 @framework/bytedance 访问 tt。
- 修改后至少执行 npm run verify；涉及配置、Bundle 或 Creator 时执行 npm run verify:all 和 Creator 构建。
- 提交标题使用 Conventional Commits，正文使用中文。`;

const COMMANDS = [
    {
        name: 'task-start.md',
        title: '任务启动',
        body: '读取 AGENTS.md、docs/ai/Architecture.md 与相关规格，先列出影响文件、验证命令和风险，再开始修改。',
    },
    {
        name: 'feature-dev.md',
        title: '功能开发',
        body: '先写失败测试，再按运行时内核、通用模块、ARPG 领域、Cocos 适配器、页面组合的顺序实现。保持单向依赖。',
    },
    {
        name: 'config-change.md',
        title: '配置变更',
        body: '只修改 configs/tables 下的 Excel。执行 npm run config:check、npm run config:export，禁止手改生成 JSON。',
    },
    {
        name: 'bug-fix.md',
        title: '缺陷修复',
        body: '复现错误、定位根因、添加回归测试、实施单一修复，最后运行相关测试与 Creator 构建。',
    },
    {
        name: 'verify.md',
        title: '完整验证',
        body: '依次执行格式、类型、单测、配置校验、AssetCode 校验、Creator Web 构建和运行态 Console 检查。',
    },
    {
        name: 'bundle-audit.md',
        title: 'Bundle 审计',
        body: '检查主包与分包预算、重复资源、缺失 Bundle 和脚本放置，任何预算超限都必须失败。',
    },
    {
        name: 'release-check.md',
        title: '发布检查',
        body: '确认配置已导出、主包小于 3.6 MB、Creator 构建成功、微信开发者工具无运行错误，并记录真机证据。',
    },
] as const;

export class InstructionGenerator {
    public generate(): readonly InstructionTarget[] {
        const targets: InstructionTarget[] = [
            {
                path: 'AGENTS.md',
                content: this.renderEntry('Codex', 'AGENTS.md'),
            },
            {
                path: 'CLAUDE.md',
                content: this.renderEntry('Claude Code', 'docs/ai/SourceRules.md'),
            },
            {
                path: '.cursor/rules/ProjectRules.mdc',
                content: [
                    '---',
                    'description: Cocos ARPG project rules',
                    'globs: ["**/*.ts", "**/*.json", "**/*.md"]',
                    'alwaysApply: true',
                    '---',
                    '',
                    this.renderEntryBody('Cursor'),
                ].join('\n'),
            },
        ];

        for (const command of COMMANDS) {
            targets.push({
                path: `.claude/commands/${command.name}`,
                content: `# ${command.title}\n\n${command.body}\n\n${CORE_RULES}\n`,
            });
        }
        return targets;
    }

    public async write(projectRoot: string): Promise<readonly string[]> {
        const written: string[] = [];
        for (const target of this.generate()) {
            const path = join(projectRoot, target.path);
            await mkdir(dirname(path), {
                recursive: true,
            });
            await writeFile(path, target.content, 'utf8');
            written.push(path);
        }
        return written;
    }

    private renderEntry(tool: string, sourcePath: string): string {
        return `# ${tool} 项目指令\n\n${this.renderEntryBody(tool)}\n\n规则源文件：\`${sourcePath}\`。修改规则后运行 \`npm run ai:sync\`。\n`;
    }

    private renderEntryBody(tool: string): string {
        return `${CORE_RULES}

## ${tool} 工作方式

- 修改前读取 docs/ai/SourceRules.md、Architecture.md、Workflow.md 和 ChangeTemplate.md。
- 优先复用既有模块和公开端口，新增抽象必须消除实际重复。
- 先运行相关失败测试，再实施最小修改。
- 完成后报告变更、验证结果和残余风险。`;
    }
}
