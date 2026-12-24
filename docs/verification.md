# 验证记录 / v1.0

验证对象：main 的应用源码提交 [c951f07](https://github.com/Kal-tist-star/ai-eval-workbench/commit/c951f07032f5bbc1cd13cdf413c8ca56c6b60b18)，以及该提交对应的 [GitHub Actions 实际运行 #51569678902](https://github.com/Kal-tist-star/ai-eval-workbench/actions/runs/51569678902)，结论为 success。

## 核心逻辑

- 本地 Node.js v24.24.0：`node --check core.js` 与 `node --check app.js` 通过。
- `node --test tests/core.test.js`：22 项全部通过，0 失败；GitHub Actions core job 再次通过。
- 均使用明确构造的演示数据，不连接模型 API，也不构成真实模型基准测试。

## 实际 Chromium 验收

本地执行环境的 Chromium 二进制缺失、官方 headless shell 下载失败，因此改用 GitHub Actions runner 的 Chromium（Playwright 1.62.0）。Browser job **success**，日志报告 **20/20 smoke checks passed**：

- 页面入口、3 条标记合成示例、初始已完成 2/3。
- 未评分不视为零；各维度完整但无证据仍待评测；再次填写证据、自动更新 A/B 和完成进度。
- 新增 Bad Case 的证据与改进；刷新后评分、记录、问题完整保留。
- 实际质量报告、整改列表；来源筛除演示数据；真实 Markdown/JSON 下载。
- 新建手动用例；错误 JSON 被拒绝且不覆盖；合法备份重新导入成功。
- 修改评分口径清除旧评分，确认恢复演示；390px 移动宽度无横向溢出。
- 0 未捕获浏览器运行时错误；0 对应用本机服务以外的外部网络请求。

[工作台实拍](workbench.webp) · [质量概览实拍](quality-report.webp) · [移动端实拍](mobile.webp)。截图来自同一次实际测试（报告截图为第 3 条合成示例已完成后）。原始 PNG 也在 [CI 截图 artifact](https://github.com/Kal-tist-star/ai-eval-workbench/actions/runs/51569678902/artifacts/17761885140)（GitHub artifact 有过期时间）内。

这仅说明所测试的浏览器行为与代码符合预期，尚未验证真实用户研究、模型效果、双人标注一致性与大型真实数据集。没有在真实设备进行逐机型测试。

## 复验

```bash
node --test tests/core.test.js
python -m pip install playwright==1.62.0
python -m playwright install chromium --only-shell
python tests/browser_smoke.py
```

`tests/browser_smoke.py` 通过本地回环服务器实际操作应用，运行完成后于 `docs/` 下保存三个 PNG 截图（请勿将含真实敏感数据的新截图提交到公开仓库）。
