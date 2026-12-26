"""Playwright regression for an already running local TKA demo."""
import json
import os
import re
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def local_origin():
    url = os.environ.get("CORE_UI_URL", "http://127.0.0.1:3012")
    if not re.fullmatch(r"http://(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?/?", url):
        raise ValueError("CORE_UI_URL must be a local HTTP origin")
    parsed = urlsplit(url)
    if parsed.port == 0:
        raise ValueError("Invalid local port")
    return f"http://{parsed.hostname}" + (f":{parsed.port}" if parsed.port not in (None, 80) else "")


def evidence_file():
    # Synthetic in-memory fixture. The v1 parser requires the HARDWARE literal.
    start, end = "2026-01-01T00:00:00Z", "2026-01-01T00:00:01Z"
    samples = [
        {
            "id": f"demo-{placement}", "recordedAt": timestamp,
            "deviceId": f"mock-{placement}", "deviceName": f"Demo {placement}",
            "placement": placement, "roll": 0, "pitch": pitch, "yaw": 0,
            "ax": 0, "ay": 0, "az": 1, "gx": 0, "gy": 0, "gz": 0,
        }
        for placement, timestamp, pitch in (("THIGH", start, 10), ("SHANK", end, 20))
    ]
    package = {
        "schemaVersion": "tka-local-evidence/v1", "exportedAt": end,
        "session": {
            "id": "demo-ui", "subjectId": "demo-subject", "status": "COMPLETED",
            "source": "HARDWARE", "sensorModel": "WT9011DCL-BT50",
            "appVersion": "synthetic-ui-test", "startedAt": start, "endedAt": end,
            "endReason": "COMPLETED", "sampleCount": len(samples), "eventCount": 1,
        },
        "samples": samples,
        "events": [{
            "id": "demo-event", "type": "DEMO", "severity": "WATCH",
            "status": "OPEN", "occurredAt": end, "title": "模拟采样异常",
            "evidence": "仅用于界面回归的模拟样本", "requiresAction": True,
        }],
    }
    return {
        "name": "demo-ui.json", "mimeType": "application/json",
        "buffer": json.dumps(package, ensure_ascii=False).encode("utf-8"),
    }


def check_page(page, errors, stage):
    scroll, width = page.evaluate("""async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(resolve));
        return [document.documentElement.scrollWidth, window.innerWidth];
    }""")
    assert not errors, f"{stage} ({width}px) pageerror: {errors}"
    assert scroll <= width, f"{stage} overflow: {scroll}px > {width}px"


def check_forms(page, errors):
    for path, title, action in (
        ("/login", "选择登录身份", "先选择登录身份"),
        ("/register", "邮箱验证码注册", "发送邮箱验证码"),
        ("/forgot-password", "重置密码", "发送验证码"),
    ):
        page.goto(path, wait_until="networkidle")
        expect(page.get_by_role("heading", name=title, exact=True)).to_be_visible()
        form = page.locator("form")
        expect(form.locator('input[type="email"]')).to_be_visible()
        expect(form.get_by_role("button", name=action, exact=True)).to_be_visible()
        if path == "/login":
            expect(form.locator('input[type="password"]')).to_be_visible()
            for role in ("家属端", "护士端"):
                expect(form.get_by_role("button", name=role)).to_be_visible()
        elif path == "/register":
            expect(form.get_by_role("button", name="验证并注册")).to_be_visible()
        check_page(page, errors, path)


def check_sensor(page, errors):
    # The live stream can keep the network busy indefinitely.
    with page.expect_response("**/api/sensor-samples?*") as samples:
        page.goto("/sensor-live")
    assert samples.value.ok, f"Sensor samples HTTP {samples.value.status}"
    expect(page.get_by_text("当前家人", exact=True)).to_be_visible()
    expect(page.get_by_role("region", name="家属易懂实时状态")).to_be_visible()
    expect(page.get_by_role("button", name="刷新", exact=True)).to_be_enabled()
    check_page(page, errors, "/sensor-live")


def check_evidence(page, errors):
    page.goto("/evidence", wait_until="networkidle")
    field = page.get_by_label("证据包 JSON", exact=True)
    expect(field).to_be_visible()
    check_page(page, errors, "evidence empty")
    field.fill('{"incomplete":')
    page.get_by_role("button", name="校验证据包").click()
    error = page.get_by_text("JSON 格式无效，请确认文件完整且没有被截断。", exact=True)
    expect(error).to_be_visible()
    check_page(page, errors, "invalid JSON")

    fixture = evidence_file()
    upload = page.locator('input[type="file"]')
    upload.set_input_files(fixture)
    summary = page.get_by_role("region", name="采集结果")
    cards = summary.locator('[data-slot="card"]')
    pending = cards.filter(has_text="待处理事件")
    event = page.get_by_role("region", name="异常事件确认")
    expect(cards.filter(has_text="真实样本").get_by_text("2 条", exact=True)).to_be_visible()
    expect(error).to_have_count(0)
    expect(pending.get_by_text("1 项", exact=True)).to_be_visible()
    expect(event.get_by_role("heading", name="模拟采样异常")).to_be_visible()
    expect(event.get_by_text("OPEN", exact=True)).to_be_visible()
    check_page(page, errors, "evidence imported")

    note = "已核对模拟样本"
    notes = event.get_by_label("模拟采样异常处理说明")
    resolve = event.get_by_role("button", name="标记已处理")
    expect(resolve).to_be_disabled()
    notes.fill(note)
    resolve.click()

    # Only reviews persist. Reopen the original, still OPEN, package after reload.
    for stage in ("resolved", "restored"):
        if stage == "restored":
            page.reload(wait_until="networkidle")
            upload.set_input_files(fixture)
        expect(event.get_by_text("RESOLVED", exact=True)).to_be_visible()
        expect(notes).to_have_value(note)
        expect(pending.get_by_text("0 项", exact=True)).to_be_visible()
        expect(page.get_by_role("heading", name="本次任务闭环完成")).to_be_visible()
        check_page(page, errors, stage)

    with page.expect_download() as download:
        page.get_by_role("button", name="导出处理报告").click()
    report = json.loads(download.value.path().read_text(encoding="utf-8"))
    assert report["schemaVersion"] == "tka-local-evidence-review/v1"
    assert report["loopComplete"] is True
    review, = report["eventReviews"]
    assert review["eventId"] == "demo-event"
    assert review["status"] == "RESOLVED" and review["note"] == note
    check_page(page, errors, "review downloaded")


def main():
    base = local_origin()
    with sync_playwright() as playwright:
        api = playwright.request.new_context()
        try:
            ready = api.get(base + "/api/health/ready", max_redirects=0)
            if not ready.ok or ready.json().get("mode") != "demo":
                raise RuntimeError("A ready local demo is required")
        finally:
            api.dispose()

        browser = playwright.chromium.launch(
            headless=True, executable_path=os.getenv("PLAYWRIGHT_CHROMIUM_EXECUTABLE") or None,
        )
        try:
            for width in (390, 1280):
                print(f"Starting {width}px", flush=True)
                context = browser.new_context(
                    base_url=base, viewport={"width": width, "height": 900},
                    service_workers="block", accept_downloads=True,
                )
                try:
                    context.route("**/*", lambda route: route.continue_()
                                  if route.request.url.startswith(base + "/") else route.abort())
                    page = context.new_page()
                    page.set_default_navigation_timeout(90000)
                    errors = []
                    page.on("pageerror", lambda error: errors.append(str(error)))
                    check_forms(page, errors)
                    for role, check in (("family", check_sensor), ("nurse", check_evidence)):
                        context.add_cookies([{"name": "tka-role", "value": role, "url": base + "/"}])
                        check(page, errors)
                finally:
                    context.close()
                assert not errors, errors
                print(f"PASS {width}px: account forms, sensor live, evidence review")
        finally:
            browser.close()


if __name__ == "__main__":
    main()
