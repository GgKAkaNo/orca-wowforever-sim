# 任务与目的说明（Task & Design Spec）

## 1. 背景与目的

用户在游玩《魔兽世界：无限》（WoW Forever）时，需要频繁对比不同武器、配装（如 T0.5 4件套 vs 6件套、木喉外套等）、天赋与输出循环的真实 DPS 差距。开源社区已有 [`wowsims/forever`](https://github.com/wowsims/forever) 项目的 `wowsimcli`（支持常规 JSON 模拟、角色分享链接解码 `decode-link` 以及面向 LLM 的 `siml` DSL）。

本项目的目的是：**构建一个独立、可 Git 管理的 Orca 自定义插件仓库（MCP 工具 + Skill），使 AI 助手能够在聊天框中直接调用本地 `wowsimcli` 引擎完成 DPS 模拟、多武器/多配装对比与结果解读。**

## 2. 技术选型与环境约束

- **运行时**：本机已安装 Node.js `v24.14.0`、Git、Go `1.26.1`、`gh` CLI。
- **模拟核心**：优先使用 `wowsims/forever` GitHub Releases 发布的预编译 `wowsimcli_windows_amd64.zip`（解压到 `bin/wowsimcli.exe`，已加入 `.gitignore`），避免源码编译要求 `go 1.27.0` 带来的版本障碍。
  - 若下载需要走代理，本机系统代理为 `127.0.0.1:7897`（`gh release download -R wowsims/forever -p "wowsimcli_windows_amd64.zip"` 也可直接使用）。
- **MCP 技术栈**：TypeScript + `@modelcontextprotocol/sdk` + `zod`（Stdio 传输），编译为 `dist/index.js`，确保启动快、跨会话稳定、不依赖临时开发服务器。
- **Orca 插件规范**：
  - 根目录放置 `plugin.json`、`mcp_config.json`、`skills/wowforever-sim/SKILL.md`。
  - `mcp_config.json` 通过 `node` 运行编译后的 `dist/index.js`（支持相对路径或环境变量配置 `WOWSIMCLI_PATH`）。

## 3. 核心功能需求（Phase 1）

### A. 自动化安装/自举脚本（`scripts/ensure-wowsimcli.ps1` 及 Node 内置检查）
- 检查 `bin/wowsimcli.exe`（或 `WOWSIMCLI_PATH`）是否存在；不存在时支持通过脚本从 `wowsims/forever` 最新 Release 下载 `wowsimcli_windows_amd64.zip` 并解压到 `bin/`，同时生成/更新 `skills/wowforever-sim/references/siml-reference.md`（通过 `wowsimcli.exe siml llm` 导出）。

### B. MCP Server 工具集（建议 4～5 个清晰工具）
请先运行 `wowsimcli.exe --help`、`wowsimcli.exe sim --help`、`wowsimcli.exe siml --help`、`wowsimcli.exe decode-link --help`、`wowsimcli.exe siml llm` 确认真实 CLI 参数和输入输出格式，再封装以下工具：

1. `wowsim_status`
   - 检查 `wowsimcli.exe` 是否就绪、版本号、支持职业与 SIML 能力摘要；未安装时返回明确引导。
2. `wowsim_decode_link`
   - 接收 `wowsims.com/forever` 角色/模拟分享链接，调用 `wowsimcli decode-link` 解析出结构化配置 JSON/SIML，方便后续修改装备。
3. `wowsim_run_siml`
   - 接收 SIML 脚本（`wowsimcli siml` 支持的简洁 DSL），运行单次模拟并返回结构化摘要（总 DPS、个人 DPS、施法/伤害占比、暴击/命中等关键指标）与原始关键结果。
4. `wowsim_run_json`
   - 接收标准 `RaidSimRequest` / `IndividualSimRequest` JSON（如玩家导出的 JSON 或修改了武器 ID 后的 JSON），调用 `wowsimcli sim` 返回精简且完整的 DPS 结果。
5. `wowsim_compare_gear`（或批量对比工具）
   - 接收基础配置（SIML 或 JSON）和多个候选替换方案（如不同武器名称/ID/附魔、套装切换），依次/并发调用 `wowsimcli` 运行模拟，直接输出按 DPS 排序的对比表格和差值（`+DPS` / `+X%`）。

> 注意：MCP 返回体应精简结构化，避免把几万行的原始逐秒 combat log 全塞进上下文；提供可选参数控制是否返回技能伤害明细（metrics breakdown）。

### C. Skill 设计（`skills/wowforever-sim/SKILL.md`）
- 教会 Agent：
  1. 何时触发本 Skill（用户问配装、武器对比、天赋取舍、导出串跑分、WoW Forever DPS 模拟）。
  2. 如何优先用 `wowsim_status` / `wowsim_decode_link` / `wowsim_run_siml` / `wowsim_compare_gear` 工具，而不是凭感觉口算 DPS。
  3. 无限服圣骑士常见注意点（如支持 `wowsims/forever` 圣骑士三系、`Seeping Willow` / `Hammer of Thundering Hooves` / `Scarlet Bonebreaker` / `Demonshear` 等武器 ID 查询或 SIML 语法引用）。
  4. 将自动生成的 `siml llm` 文档作为 `references/siml-reference.md` 供按需查阅，保持 `SKILL.md` 本身精炼。

## 4. 验收标准

1. **Git 规范**：仓库内代码结构清晰，提交历史干净，二进制与 `node_modules` 均被 `.gitignore` 正确排除。
2. **真实可运行**：
   - `npm install`、`npm run build`（生成 `dist/index.js`）全部成功且无 TypeScript 报错。
   - `bin/wowsimcli.exe` 下载就位，执行测试确认 `wowsimcli.exe` 能正常跑通。
3. **测试覆盖**：
   - 有自动化单元测试（如参数校验、CLI 输出解析、对比排序逻辑）与真实端到端验证测试（通过 MCP stdio 客户端调用 `tools/list` 与一次真实惩戒骑 DPS 模拟，并对比【横扫重锤】、【雷霆之蹄战锤】、【血色碎骨者/斩魔者】）。
4. **Orca 插件就绪**：
   - `plugin.json`、`mcp_config.json`、`skills/wowforever-sim/SKILL.md` 格式符合 Orca / Antigravity Customization 规范，可直接挂载启用。
