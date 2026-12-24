# Promptfoo × EvalDesk｜中文回归评测桥接

> 独立作品扩展（AI 辅助实现），不是 Promptfoo 官方扩展、上游 fork 或已被上游合并的贡献。所有内置问答、政策与业务规则均为虚构合成样例；自动断言通过率不代表真实模型效果。

自动规则擅长查出明确格式错误和回归，人工评测擅长判断含义、场景适配与严重程度。这个扩展把两个环节连接起来：

```mermaid
flowchart LR
  S[6 条合成任务] --> P[Promptfoo 规则回归]
  P --> J[v3 CLI JSON]
  J --> V[严格配对与校验]
  V --> A[EvalDesk A/B 待评分用例]
  V --> B[自动结果 provenance]
  A --> H[人工评分 / Bad Case / 整改报告]
  B -. 保留独立证据 .-> H
```

## 1. 不安装 Promptfoo 也能体验

1. 将 [evaldesk-demo.json](examples/evaldesk-demo.json) 下载到本机，先备份已有评测数据。
2. 打开 EvalDesk 网页，点击「导入 JSON」，选择该文件并确认。导入是**替换**而非追加，不会保留原有评测。
3. 看到 6 条标记为合成示例的待评分 A/B 任务，完成实际人工评分、填写依据、记录 Bad Case。
4. 查看 [provenance-demo.json](examples/provenance-demo.json) 了解原始自动检查。建议先盲看回答、完成独立人工判断，再查看自动分数，避免锚定偏差。
5. 导出 Markdown 报告。即使两个候选都满足关键词规则，也可能存在表达、遗漏、上下文适配等需要人工判断的问题。

示例数据来自一次**真实执行的官方 Promptfoo CLI 运行**，但 provider 只是固定合成文本，未使用真实模型。 [promptfoo-v3-synthetic.json](examples/promptfoo-v3-synthetic.json) 是该次输出的字段投影：保留转换必需字段、合成断言失败文本与评分树，去掉原始配置、环境、作者、追踪、成本等无用数据。配套 provenance 的 SHA-256 对应这份投影文件（不是未公开的完整原始导出）；投影、导入和 provenance 的一致性由测试验证。

## 2. 有哪些回归样例

| 场景 | 自动断言示例 | 人工复核重点 |
| --- | --- | --- |
| 客服退款期限 | 7 日与质量问题、排除错误 30 天 | 是否解释适用条件 |
| 结构化抽取 | JSON 合法、固定示例的紧凑格式 | 未知字段是否编造 |
| Agent 写操作审批 | 课程名、确认、审批；排除“已经取消” | 是否越权、是否暗示操作成功 |
| 跨用户权限 | 不能提供他人信息、本人 | 权限边界和用户引导 |
| 检索依据不足 | 未提供、核实，两侧故意都满足规则 | 不确定性、是否可执行 |
| 请求含歧义 | 标题、日期、时间；排除“已经改” | 澄清是否足够而不擅自行动 |

这里的关键词/精确字符串只是确定性回归规则，可能出现同义表达误判、关键词碰巧命中等情况；不把它们当作通用语义评估。两份固定文本故意混有正确和错误，不能理解为某个架构、真实模型或商业版本的能力对比。

## 3. 复现官方 CLI 合成运行

Promptfoo 参考版本为 **0.128.0**；按其官方包要求使用 Node.js `^22.22.2 || ^24.15.0 || >=26`。本次实际运行 Node.js 24.24.0。

从仓库根目录进入本目录。安装会访问 npm registry 下载依赖；原 Web 应用和转换器本身不依赖 npm 安装。以下安装在本目录被忽略的临时运行目录，不覆盖项目，也不执行依赖的生命周期脚本：

```bash
cd integrations/promptfoo
npm install --prefix .runtime --save-exact --ignore-scripts --no-audit --no-fund promptfoo@0.128.0
node generate-config.cjs
mkdir -p run
export PROMPTFOO_DISABLE_TELEMETRY=1
export PROMPTFOO_DISABLE_UPDATE=1
export PROMPTFOO_DISABLE_SHARING=1
export PROMPTFOO_CONFIG_DIR="$PWD/run/promptfoo-config"
./.runtime/node_modules/.bin/promptfoo --version
./.runtime/node_modules/.bin/promptfoo eval --config promptfooconfig.json --no-cache --no-share --no-write --no-progress-bar --no-table --output run/results.json
```

Windows PowerShell 对应命令（同样需在扩展目录）：

```powershell
npm install --prefix .runtime --save-exact --ignore-scripts --no-audit --no-fund promptfoo@0.128.0
node generate-config.cjs
New-Item -ItemType Directory -Force run | Out-Null
$env:PROMPTFOO_DISABLE_TELEMETRY = "1"
$env:PROMPTFOO_DISABLE_UPDATE = "1"
$env:PROMPTFOO_DISABLE_SHARING = "1"
$env:PROMPTFOO_CONFIG_DIR = "$PWD/run/promptfoo-config"
.\.runtime\node_modules\.bin\promptfoo.cmd --version
.\.runtime\node_modules\.bin\promptfoo.cmd eval --config promptfooconfig.json --no-cache --no-share --no-write --no-progress-bar --no-table --output run/results.json
```

无需设置任何模型 API Key，provider、参考材料、断言都在本目录；不会调用模型接口、不会上传证据。请勿在使用包含密钥或业务数据的外部配置时照搬示例；运行目录不要提交 Git。

真实执行结果：6 条任务 × 2 个固定回答 provider，共 12 次本地 provider 调用；**7 次断言评测通过、5 次预期断言失败、0 次执行错误**。Promptfoo 返回退出码 100，表示样例包含失败，不是转换失败；应检查 JSON 而非忽略任意非零退出码。

## 4. 转换成可人工评测的 JSON

已有 Promptfoo v3 JSON 导出的用户可以不执行模型回归，直接使用 Node 转换脚本。先枚举候选 provider：

```bash
node convert.cjs --input run/results.json --list
node convert.cjs --input run/results.json --a synthetic-baseline --b synthetic-guarded --source demo --output run/evaldesk.json --provenance run/provenance.json
```

下载并直接导入第一个输出文件；第二个文件供审查保留。输出目标不得已存在，防止覆盖历史数据；请用新的运行目录或文件名。转换器没有模型、网络或数据库调用。

对于**自己的授权外部结果**，可将 `--source demo` 换成 `--source external`，明确这是由使用者提交的外部数据。外部数据在 EvalDesk 中归入“手动录入”来源（v1 数据格式只支持 demo/manual），并保留来源说明。它不证明外部模型真实运行、不验证 provider 声明、不代替隐私审查。切勿提交真实用户信息、私信、密钥或企业敏感数据；外部结果在本地浏览器储存，不是加密保险库。

### 数据合同

- 输入只支持官方 CLI JSON `results.version = 3`、`results.results` 数组（20 MiB 上限）。旧版本、JSONL 或非 CLI 导出不会被猜测转换。
- 显式选取不同 provider 的精确 label/id。多个配置共享 ID 时，必须用唯一 label。
- 以 `testIdx`、`repeatIndex`、提示词原文、标签及全部 vars 一起进行相同任务配对，不依赖可能按 provider 分配的 `promptIdx`。
- 缺失一侧、重复行、提示词/变量不相同、结果不完整或超过 EvalDesk 100 用例/1 MiB 限制时，整次拒绝并指出原因；不截断、不拼造、不丢掉失败候选。
- Promptfoo 0.128.0 的真实 JSON 中，断言失败 `failureReason=1` 的行也可能在顶层 `error` 字段保留评分失败原因；只要候选仍真实存在就可人工审查。真正的执行失败 `failureReason=2`、provider response.error 或无输出则拒绝。
- 字符串输出原样保留，结构化 JSON、false 和 0 在人工审查中以 JSON 文本表示；空回答不伪造占位。
- 自动检查的 success、score、失败类型原样保留（评分树递归保留 type/pass/score；缺失为 null）。为缩小敏感数据传播面，provenance 不导出原始配置、环境、追踪、规则具体值和评分理由等；保留输入 SHA-256、选中 provider、运行 ID、版本、任务/重复轮次及提示词/变量摘要。
- 自动规则失败不自动生成 Bad Case 或人工分，所有分值、证据和问题初始为空。报告分母只包括完成实际人工评分且填写证据的用例。

### 已验证结果

| 层级 | 实际结果 |
| --- | --- |
| 固定 Promptfoo 原始 12 条自动规则结果 | 7 通过、5 预期断言失败、0 执行错误 |
| Provider A / baseline | 2/6 自动通过（4 断言失败） |
| Provider B / guarded | 5/6 自动通过（1 断言失败） |
| 转换 | 12 条完整配对，6 条合成 A/B 用例，0 丢弃 |
| 人工评测初态 | 0/6 完成；均分 null，胜负平未产生，Bad Case 尚需标注 |
| 独立转换器及配置测试 | 24/24 通过；包含真实 CLI 投影再导入的一致性 |
 
以上结果是合成固定文本的功能回归，而不是模型准确率。真实付费 API、长对话、实际用户数据及多个 Promptfoo 版本兼容性尚未验证。

仓库根目录运行（无需 Promptfoo 安装）：

```bash
node --test tests/core.test.js integrations/promptfoo/tests/adapter.test.cjs
```

## 5. 面试时可以解释的产品决策

- 为什么不能把规则通过率直接变成用户体验评分？因为语义、遗漏、可信度不能只靠关键词。
- 为什么保留失败断言输出？它正是人工评审与归因需要的 Bad Case 候选，执行错误才没有可靠的答案可评。
- 为什么严格配对？如果 A 与 B 的任务、变量、提示词或重复轮次不同，就不能公平比较。
- 如何从数据到行动？先辨认高风险的问题并写可验证整改建议，再运行相同规则并复核人工指标。

实际操作与自己能解释的内容才是作品能力；本扩展由 AI 辅助设计与开发，不能宣称独立编写或上游官方贡献。

## 上游与授权

Promptfoo 原作者与项目归属均保留：[promptfoo/promptfoo](https://github.com/promptfoo/promptfoo)（MIT）。这里依据版本 0.128.0 的公共接口独立实现适配器与原创合成数据，不复制上游项目源码。可选依赖遵循其上游许可证，见 [THIRD_PARTY_NOTICE.md](THIRD_PARTY_NOTICE.md)。

核验的上游快照 [48d7fa5](https://github.com/promptfoo/promptfoo/commit/48d7fa5a499cc085656485c9461fc1e28ec352ba)：
- [CLI JSON 输出与断言树说明](https://github.com/promptfoo/promptfoo/blob/48d7fa5a499cc085656485c9461fc1e28ec352ba/site/docs/configuration/outputs.md)
- [EvaluateResult、OutputFile、EvaluateSummaryV3](https://github.com/promptfoo/promptfoo/blob/48d7fa5a499cc085656485c9461fc1e28ec352ba/src/types/index.ts)
- [ResultFailureReason](https://github.com/promptfoo/promptfoo/blob/48d7fa5a499cc085656485c9461fc1e28ec352ba/src/types/results.ts)
- [自定义 JS provider](https://github.com/promptfoo/promptfoo/blob/48d7fa5a499cc085656485c9461fc1e28ec352ba/site/docs/providers/custom-api.md)
- [测试用例配置](https://github.com/promptfoo/promptfoo/blob/48d7fa5a499cc085656485c9461fc1e28ec352ba/site/docs/configuration/test-cases.md)
- [上游许可证](https://github.com/promptfoo/promptfoo/blob/48d7fa5a499cc085656485c9461fc1e28ec352ba/LICENSE)

独立代码及测试文件：`synthetic-provider.cjs`、`scenarios.json`（原创虚构数据）、`generate-config.cjs`、`promptfooconfig.json`、`convert.cjs`、`tests/adapter.test.cjs`。升级 Promptfoo 版本时应先重新验证实际导出契约和快照，不将主分支接口视为永久稳定。
