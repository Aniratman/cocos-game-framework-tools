# Cocos Game Framework Tools

Cocos Creator 3.8.x 项目的 Excel 配表、资产编号、Bundle 预算和 AI 协同工具链。工具链运行在 Node.js 侧，不进入游戏运行时包体。

## 能力范围

- 递归发现 Excel 工作簿。
- 读取字段、类型、说明和数据行。
- 校验主键、字段类型、引用和重复定义。
- 生成确定性 JSON、运行时类型和 Bundle manifest。
- 通过位域分配稳定的 32 位资产编号。
- 检查主包和子包体积预算。
- 生成 Codex、Claude Code 和 Cursor 工作流指令。
- 校验 Conventional Commits 命名规则。

## 项目输入

```text
configs/
├─ tables/
│  ├─ shared/
│  └─ arpg/
├─ identity/
│  └─ AssetCodeRegistry.json
└─ bundles/
   └─ *.json
```

当前配表约定：

- 第 1 行字段名，使用 camelCase。
- 第 2 行类型。
- 第 3 行中文说明。
- 第 4 行开始为数据。
- 每个 Sheet 必须有唯一 `id`。

## 生成物

```text
assets/
├─ bundles/
│  ├─ config-common/
│  │  ├─ manifest.json
│  │  └─ tables/shared/
│  └─ config-arpg/
│     ├─ manifest.json
│     └─ tables/arpg/
└─ scripts/generated/config/
   └─ ConfigTypes.ts
```

生成文件由工具链维护，禁止手工修改。

## 常用命令

```powershell
npm run verify
npm run cli -- config:check --root ../..
npm run cli -- config:export --root ../..
npm run cli -- asset:allocate --root ../..
npm run cli -- verify:commit-message --message "docs: 补充工具链说明"
```

父项目根目录还提供以下快捷命令：

```powershell
npm run config:check
npm run config:export
npm run asset:allocate
npm run ai:sync
npm run verify:commit-message
```

## 开发约定

- Node.js ESM。
- TypeScript 严格模式。
- 禁止 `any`。
- 使用 4 个空格和 Prettier。
- 生成的 JSON 必须保持稳定字段顺序和 LF 换行。
- 配置导出失败必须返回非零退出码，不能生成半成品。

## 当前边界

工具链目前按 `shared`、`arpg` 前缀决定配置 Bundle，尚未读取项目级 `configs/bundle-map.json`。`TableKeys.ts`、`IdTypes.ts` 和 `TableRegistry.ts` 也尚未生成。问题关闭前，不应把当前版本视为完整配置驱动终版。

完整问题记录见父项目的 `docs/qa/DesignConformanceIssues.md`。
