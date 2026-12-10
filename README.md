# Cocos Game Framework Tools

Cocos Creator 项目的 Excel、Schema、配置生成、资产编号、质量检查工具链。代码运行在 Node.js 侧，不进入游戏包体。

## 项目目标

- 让 Excel 成为玩法数值、文本和资源映射的唯一来源。
- 在导表前验证字段、主键、枚举、外键和唯一性。
- 生成稳定、可编译、可审计的运行时配置和项目清单。
- 让命名、架构、资源身份和 Bundle 预算可以自动检查。
- 让 Codex、Claude Code 和开发者共享同一套验证命令。

## 目录

```text
tools/framework/
├─ src/
│  ├─ asset/       # AssetCode 分配和校验
│  ├─ bundle/      # Bundle 预算
│  ├─ cli/         # CLI 与命令分发
│  ├─ config/      # Excel、Schema、校验和生成
│  ├─ git/         # Commit message 校验
│  ├─ project/     # Bundle 计划和模块清单生成
│  └─ quality/     # 命名、架构和类型导入检查
├─ tests/
├─ package.json
└─ tsconfig.json
```

## 配置输入

```text
configs/
├─ tables/
│  ├─ <namespace>/
│  │  ├─ <Workbook>.xlsx
│  │  └─ <Workbook>.schema.json
├─ identity/AssetCodeRegistry.json
├─ bundle-map.json
└─ project-manifest.json
```

### 多 Sheet 工作簿

- 工作簿可以包含同一业务域的多个 Sheet。
- Sheet 名使用 PascalCase。
- 配表目录的每段名称以小写英文字母开头，后续可用英文字母和数字。
- TableKey 由目录命名空间和 Sheet 名构成，例如 `arpg.combat.Skill`。
- 普通表使用唯一字符串主键 `id`，`UiRoute` 用 `key`，`AudioRoute` 用 `cueId`。

### Excel 行结构

| 行  | 内容              |
| --- | ----------------- |
| 1   | 字段名，camelCase |
| 2   | 字段类型          |
| 3   | 中文说明          |
| 4+  | 数据              |

支持的基础类型：

- `string`
- `number`
- `bool`
- `enum:<Name>`
- `string[]`
- `number[]`
- `enum:<Name>[]`
- `object`
- `object[]`
- `ref:<TableKey>`
- `ref:<TableKey>[]`
- `asset:<AssetType>`
- `asset:<AssetType>[]`

## Schema

Schema 使用 JSON，按 TableKey 声明约束：

```json
{
    "enums": {
        "SkillShape": {
            "comment": "Skill hit shape",
            "members": [
                { "key": "Self", "value": "self", "comment": "Self" },
                { "key": "Arc", "value": "arc", "comment": "Arc" }
            ]
        }
    },
    "tables": {
        "arpg.combat.Skill": {
            "fields": {
                "cooldown": {
                    "min": 0
                }
            },
            "unique": [["id"]]
        }
    }
}
```

Schema 是可选的增强约束层。基础类型、数组、枚举和引用直接由 Excel 类型行驱动；只有没有 Schema 文件或没有字段条目时才表示没有额外约束。

当前支持：

- Schema 漂移检查。
- Excel 类型列中的集中枚举 `enum:<Name>` 和内联枚举。
- 固定数值范围。
- 同行字段范围和选项，例如 `minField`、`maxField`、`inField`。
- 复合唯一键。
- 嵌套对象 `properties`、`required` 和递归字段校验。

`npm run config:schema:init` 可以为缺失 Schema 的工作簿生成骨架，并从 Excel 的 `enum:<Name>` 列和实际取值补齐缺失枚举成员。已有枚举定义和约束不会被覆盖。`config:check` 和 `config:export` 都会执行 Schema 校验。

集中枚举定义来自工作簿同级 `<Workbook>.schema.json` 的顶层 `enums`。Excel 类型列直接使用 `enum:<Name>`，导出器会校验取值、生成 `ConfigEnums.ts`，并把类型列映射到生成类型。新增枚举不需要修改工具源码。

Excel 第三行的中文字段说明会作为 JSDoc 写入 `ConfigTypes.ts` 对应字段。

## 配置流水线

1. 读取 `configs/bundle-map.json`，确定配置输出 Bundle 和加载阶段。
2. 递归发现 Excel 工作簿。
3. 读取字段、类型、说明和数据行。
4. 转换单元格并校验唯一主键。
5. 执行外键、枚举、范围和唯一键校验。
6. 生成每张表的确定性 JSON。
7. 生成 Bundle manifest。
8. 生成运行时类型和配置索引。

## 生成物

```text
assets/bundles/<bundle>/
├─ manifest.json
└─ tables/<namespace>/<Sheet>.json

assets/scripts/generated/
├─ config/ConfigEnums.ts
├─ config/ConfigTypes.ts
├─ config/TableRegistry.ts
├─ project/BundleLoadPlan.ts
└─ project/ProjectManifest.ts
```

生成目录禁止手工修改。失败时必须停止生成，不留下半成品。

配置接口按目录生成纯类型命名空间。例如，表键 `arpg.combat.Weapon` 对应
`Arpg.Combat.WeaponConfig`。`TableRegistry.ts` 用完整表键索引配置接口，并派生 `ConfigTableKey`。

在 Schema 的表定义中添加 `"constants": { "typeField": "kind", "valueField": "value" }` 可导出常量对象。每行以 `id` 为键，值按 `string`、`number`、`bool` 或相应的一维数组类型转换。数组可填写 JSON 或逗号分隔的值，空白单元格导出为 `[]`。填写可选 `metadata` 后，每个键对应包含值列和所列字段的对象。值列的 `inField` 选项按标量或数组元素的类型转换。

### UI 和音频路由

`UiRoute` 使用 `key`、`bundle`、`prefab`、`allowDuplicate`。
`AudioRoute` 使用 `cueId`、`bundle`、`path`、`maxConcurrent`、`volumeGroup`。
多个玩法可以各自维护路由 Sheet。填写 Bundle 内相对加载路径，省略文件后缀。

`config:check` 和 `config:export` 检查主键、字段及资源路径。导出生成配置 JSON 与路由键类型。
`config:watch` 监听工作簿所在目录。调整 Bundle、Prefab 或音频资源后，重新执行校验和导表。

## 项目清单

`configs/project-manifest.json` 声明：

- 启用模块及依赖。
- Bundle 加载阶段。
- 运行时需要生成的模块注册顺序。

`project:generate` 输出 Bundle 加载计划和模块清单，项目组合根只消费生成结果。

## AssetCode

资产定义表可通过 `--asset-workbook` 指定，路径相对于 `--root`。例如
`npm run cli -- asset:allocate --root ../.. --asset-workbook configs/custom/Assets.xlsx`。
验证同一份登记表时，向 `verify:asset-codes` 或 CLI 的 `verify:all` 传入相同路径。

- 通过位域布局分配稳定的 32 位资产编号。
- 编号由 `configs/identity/AssetCodeRegistry.json` 维护。
- 新编号只能通过 `asset:allocate` 分配。
- 编号不得复用，分类或布局变更必须提供迁移。
- 运行时只通过 `AssetCodeCodec` 编解码，不直接在业务代码中做位运算。

## 质量检查

### 命名

- TypeScript 文件名使用 PascalCase，入口文件 `index.ts` 和 `version.ts` 例外。
- 禁止 `I`、`E`、`T` 类型前缀。

### 架构

- 禁止深层模块导入、通配别名和 `db://` 静态导入。
- 禁止领域层导入 `cc`。
- 平台适配器必须按运行时平台选择；禁止在适配器之外直接访问 `wx` 或 `tt`。
- 禁止 `import type` 绑定用于构造、调用、继承或普通值导出。

### Bundle

- 校验主包大小。
- 统计分包。
- 检查预算和非预期资源。

## 常用命令

在工具仓库内：

```powershell
npm run verify
npm run cli -- config:check --root ../..
npm run cli -- config:export --root ../..
npm run cli -- config:watch --root ../..
npm run cli -- project:generate --root ../..
npm run cli -- asset:allocate --root ../..
npm run cli -- verify:commit-message --message "docs: 更新工具链说明"
```

在游戏项目根目录：

```powershell
npm run config:check
npm run config:export
npm run config:watch
npm run project:generate
npm run asset:allocate
npm run verify:naming
npm run verify:architecture
npm run verify:asset-codes
npm run verify:bundles
npm run verify:all
```

## 开发约定

- Node.js ESM。
- TypeScript 严格模式。
- 禁止 `any`。
- 使用 4 个空格和 Prettier。
- JSON 使用稳定字段顺序和 LF。
- CLI 失败返回非零退出码。
- 新增校验规则必须补充单元测试和失败用例。

## 独立验证

```powershell
npm run format:check
npm run lint
npm run verify:types
npm test
npm run verify
```

工具仓库可以独立安装和测试；接入游戏项目后，依赖由根 npm workspace 统一管理。
