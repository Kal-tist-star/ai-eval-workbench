"""Actual Chromium smoke path; no remote API, synthetic data only.

Optional browser QA: python -m pip install playwright; python -m playwright install chromium.
If Chromium is installed separately, supply CHROMIUM_PATH=/path/to/chromium.
"""
from functools import partial
import http.server
import json
import os
from pathlib import Path
import tempfile
import threading
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[1]

class QuietServer(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *_):
        pass

server = http.server.ThreadingHTTPServer(("127.0.0.1", 0), partial(QuietServer, directory=str(ROOT)))
threading.Thread(target=server.serve_forever, daemon=True).start()
url = f"http://127.0.0.1:{server.server_address[1]}/"
checks = 0
def check(value, message):
    global checks
    assert value, message
    checks += 1
    print(f"PASS {checks:02}: {message}")

try:
    with sync_playwright() as p, tempfile.TemporaryDirectory() as tmp:
        launch = {"headless": True}
        if os.getenv("CHROMIUM_PATH"):
            launch["executable_path"] = os.getenv("CHROMIUM_PATH")
        browser = p.chromium.launch(**launch)
        context = browser.new_context(viewport={"width": 1440, "height": 1000}, accept_downloads=True)
        page = context.new_page()
        errors = []
        external = []
        page.on("pageerror", lambda err: errors.append(str(err)))
        page.on("request", lambda req: external.append(req.url) if not req.url.startswith(url) and not req.url.startswith("blob:") else None)
        page.on("dialog", lambda dialog: dialog.accept())
        page.goto(url)
        check(page.title().startswith("EvalDesk"), "App entry loads")
        check(page.locator("#caseList .case").count() == 3, "Three labeled synthetic cases")
        check("2 / 3" in page.locator("#metrics").inner_text(), "Initial reviewed count")
        page.screenshot(path=str(ROOT / "docs/workbench.png"), full_page=True)
        page.locator('[data-select="demo3"]').click()
        check("待完成评测" in page.locator("#resultBar").inner_text(), "Pending case is not treated as zero")
        for selector in page.locator("[data-score]").all():
            selector.select_option("4" if selector.get_attribute("data-side") == "B" else "1")
        check("待完成评测" in page.locator("#resultBar").inner_text(), "Complete scores require evidence")
        page.locator("#evidenceInput").fill("回答 A 虚构已取消操作；B 询问必要信息并尊重审批。")
        check("B 回答胜出" in page.locator("#resultBar").inner_text() and "3 / 3" in page.locator("#metrics").inner_text(), "Evidence completes evaluation and updates metrics")
        page.locator('[data-action="issue"]').click()
        page.locator("#issueFields [name=category]").select_option("指令遵循")
        page.locator("#issueFields [name=severity]").select_option("P1 重要")
        page.locator("#issueFields [name=evidence]").fill("A 宣称已经取消，和申请流程矛盾。")
        page.locator("#issueFields [name=action]").fill("先显示申请确认页，禁止虚构执行结果。")
        page.locator("#issueForm button[type=submit]").click()
        check("禁止虚构执行结果" in page.locator(".issue-list").inner_text(), "Bad Case saved with action")
        page.reload()
        page.locator('[data-select="demo3"]').click()
        check("B 回答胜出" in page.locator("#resultBar").inner_text() and "禁止虚构执行结果" in page.locator(".issue-list").inner_text(), "Scores, notes and issues survive reload")
        page.locator("#navReport").click()
        check("3 条" in page.locator("#reportView").inner_text() and "整改优先级" in page.locator("#reportView").inner_text(), "Actual report and remediation visible")
        page.screenshot(path=str(ROOT / "docs/quality-report.png"), full_page=True)
        page.locator("#reportFilter").select_option("manual")
        check("0 条" in page.locator("#reportView").inner_text(), "Demo-only evaluations can be excluded")
        page.locator("#reportFilter").select_option("demo")
        with page.expect_download() as md:
            page.locator("#reportExport").click()
        report = Path(md.value.path()).read_text(encoding="utf-8")
        check("合成示例不是实测模型输出" in report and "禁止虚构执行结果" in report, "Actual Markdown download carries caveat and actions")
        with page.expect_download() as j:
            page.locator("#exportJSON").click()
        data = Path(j.value.path()).read_text(encoding="utf-8")
        parsed = json.loads(data)
        check(parsed["version"] == 1 and len(parsed["cases"]) == 3, "Actual JSON download valid")
        page.locator("#createBtn").click()
        for k,v in {"title":"测试手动用例","domain":"功能验收","prompt":"输出字符串 OK","a":"OK","b":"NO","reference":"OK"}.items():
            page.locator(f"#editorContent [name={k}]").fill(v)
        page.locator("#editorForm button[type=submit]").click()
        check(page.locator("#caseList .case").count() == 4 and "测试手动用例" in page.locator(".detail-title").inner_text(), "New manual case created and selected")
        page.locator("#importFile").set_input_files({"name":"invalid.json","mimeType":"application/json","buffer":b'{"version":99}'})
        page.wait_for_function("document.querySelector('#toast').textContent.includes('导入失败')")
        check("导入失败" in page.locator("#toast").inner_text() and page.locator("#caseList .case").count()==4, "Invalid import rejected without replacing data")
        page.locator("#importFile").set_input_files({"name":"export.json","mimeType":"application/json","buffer":data.encode("utf-8")})
        page.wait_for_function("document.querySelectorAll('#caseList .case').length === 3")
        check(page.locator("#caseList .case").count()==3, "Validated export re-imports successfully")
        page.locator("#rubricBtn").click()
        page.locator("#rubricRows [name=weight]").first.fill("40")
        page.locator("#rubricForm button[type=submit]").click()
        check("0 / 3" in page.locator("#metrics").inner_text(), "Rubric revision invalidates old scoring")
        page.locator("#resetDemo").click()
        check("2 / 3" in page.locator("#metrics").inner_text(), "Explicit restore recovers synthetic dataset")
        page.set_viewport_size({"width":390,"height":844})
        page.reload()
        check(page.evaluate("document.documentElement.scrollWidth <= innerWidth"),"Mobile layout has no horizontal overflow")
        page.screenshot(path=str(ROOT / "docs/mobile.png"), full_page=True)
        # The optional integration uses the normal file-import entry point.
        sample = ROOT / "integrations/promptfoo/examples/evaldesk-demo.json"
        page.locator("#importFile").set_input_files(str(sample))
        page.wait_for_function("document.querySelectorAll('#caseList .case').length === 6")
        check("0 / 6" in page.locator("#metrics").inner_text() and "待完成评测" in page.locator("#resultBar").inner_text(), "Actual Promptfoo synthetic sample imports six pending A/B cases")
        page.locator("#navReport").click()
        page.locator("#reportFilter").select_option("demo")
        check("当前 6 条用例" in page.locator("#reportView").inner_text() and "尚无完整评分" in page.locator("#reportView").inner_text() and "分母 0" in page.locator("#reportView").inner_text(), "Converted synthetic results never create human averages")
        check(not errors, f"No uncaught browser errors ({errors})")
        check(not external, "No external network requests")
        browser.close()
finally:
    server.shutdown()
print(f"{checks} browser smoke checks passed")
