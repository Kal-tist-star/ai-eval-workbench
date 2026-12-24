# 验证记录

## 已完成

- Node.js v24.24.0，`node --check core.js` 与 `node --check app.js` 通过。
- `node --test tests/core.test.js`：22 项全部通过，0 失败。
- 核心验证均基于明确构造的演示数据，不连接模型 API，也不构成真实模型基准测试。

## 浏览器验证

已编写可复现的真实 Chromium smoke 脚本（见 `tests/browser_smoke.py`）。当前执行环境预装 Chromium 路径的实际二进制缺失，首次启动失败；尝试通过 Playwright 官方下载 headless shell 也因 CDN 返回 403 失败。未确认浏览器交互测试结果，不宣称已通过。若将来在安装有 Playwright Chromium 的环境运行，脚本会验证页面入口、评分与证据、Bad Case、报告、JSON 导入导出、恢复、持久化与移动端布局。

仓库提供 GitHub Actions 的核心测试与 Chromium smoke 工作流；实际执行状态以 Actions 结果为准，未运行不代表已验证。
