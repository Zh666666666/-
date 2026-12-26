"""Permanent PM quality & responsive UX regression suite for local TKA demo."""
import os
import re
from urllib.parse import urlsplit

from playwright.sync_api import expect, sync_playwright


def local_origin():
    url = os.environ.get("PM_UI_URL") or os.environ.get("CORE_UI_URL") or "http://127.0.0.1:3015"
    if not re.fullmatch(r"http://(?:localhost|127\.0\.0\.1)(?::[0-9]{1,5})?/?", url):
        raise ValueError("PM_UI_URL must be a local HTTP origin")
    parsed = urlsplit(url)
    return f"http://{parsed.hostname}" + (f":{parsed.port}" if parsed.port not in (None, 80) else "")


def assert_no_overflow(page, errors, label):
    scroll_w, inner_w = page.evaluate("""async () => {
        await document.fonts.ready;
        await new Promise(resolve => requestAnimationFrame(resolve));
        return [document.documentElement.scrollWidth, window.innerWidth];
    }""")
    assert not errors, f"{label} pageerror: {errors}"
    assert scroll_w <= inner_w, f"{label} overflow: {scroll_w}px > {inner_w}px"


def check_family_console(page, errors, width):
    page.goto("/family", wait_until="domcontentloaded")
    page.wait_for_timeout(900)
    assert_no_overflow(page, errors, f"/family today {width}px")
    if width >= 1280:
        header = page.locator("main header").nth(1)
        for dup in ("预约护理", "个人资料"):
            assert header.get_by_text(dup, exact=True).count() == 0, f"Duplicate family header link: {dup}"
        for tab in ("数据趋势", "护士建议", "照护工具", "今日陪伴"):
            page.get_by_role("button", name=tab, exact=True).click()
            page.wait_for_timeout(150)
            assert_no_overflow(page, errors, f"/family {tab} {width}px")
    else:
        expect(page.get_by_role("heading", name="摘要", exact=True)).to_be_visible()
        checkin = page.get_by_role("button", name="完成今日陪伴打卡")
        expect(checkin).to_be_visible()
        checkin.click()
        expect(page.get_by_role("button", name="今日陪伴已打卡")).to_be_disabled()


def check_family_profile(page, errors, width):
    page.goto("/family/profile", wait_until="domcontentloaded")
    page.wait_for_timeout(900)
    assert_no_overflow(page, errors, f"/family/profile {width}px")
    if width == 390:
        scroll_h = page.evaluate("() => document.documentElement.scrollHeight")
        assert scroll_h <= 2450, f"/family/profile 390px exceeded height budget: {scroll_h}px"
    assert page.locator('input[type="password"]:visible').count() == 0, "Password form should be collapsed by default"
    page.locator("summary", has_text="账号安全").click()
    page.wait_for_timeout(120)
    assert page.locator('input[type="password"]:visible').count() >= 2, "Password disclosure failed to expand"


def check_nurse_console(page, errors, width):
    page.goto("/nurse", wait_until="networkidle")
    assert_no_overflow(page, errors, f"/nurse overview {width}px")
    if width >= 1280:
        header = page.locator("main header").first
        for dup in ("护士资料", "护理预约", "家属端", "退出"):
            assert header.get_by_text(dup, exact=True).count() == 0, f"Duplicate nurse header button: {dup}"
    search = page.locator('input[placeholder="搜索姓名或床号"]:visible').first
    expect(search).to_be_visible()
    search.fill("8 床")
    page.wait_for_timeout(120)
    expect(page.get_by_text("李建国").first).to_be_visible()
    search.fill("无此患者ZZZ")
    page.wait_for_timeout(120)
    page.get_by_role("button", name="清空筛选").first.click()
    page.wait_for_timeout(120)

    for tab in ("预警", "指导", "记录", "路径", "总览"):
        page.get_by_role("button", name=tab, exact=True).click()
        page.wait_for_timeout(180)
        assert_no_overflow(page, errors, f"/nurse {tab} {width}px")
        if width == 390 and tab in ("预警", "指导", "记录"):
            expect(page.get_by_role("button", name="切换患者（共 3 位）")).to_be_visible()


def check_nurse_patient_record(page, errors, width):
    page.goto("/nurse/patients/demo-patient-1", wait_until="domcontentloaded")
    page.wait_for_timeout(900)
    assert_no_overflow(page, errors, f"/nurse/patients/demo-patient-1 {width}px")
    expect(page.locator("h1")).to_be_visible()
    assert page.locator("input:disabled, textarea:disabled, select:disabled").count() == 0, "Read-only record must not show disabled inputs"
    if width == 390:
        scroll_h = page.evaluate("() => document.documentElement.scrollHeight")
        assert scroll_h <= 1800, f"Standalone patient record too tall at 390px: {scroll_h}px"
    page.get_by_role("button", name="编辑患者档案").click()
    expect(page.get_by_role("button", name="保存并同步")).to_be_visible()
    page.get_by_role("button", name="取消").first.click()


def check_appointments_history_legal(page, errors, width):
    page.goto("/appointments", wait_until="domcontentloaded")
    page.wait_for_timeout(900)
    assert_no_overflow(page, errors, f"/appointments nurse {width}px")
    assert "直接提交让护士评估" not in (page.locator("body").text_content() or ""), "Nurse appointments showed family copy"
    page.get_by_role("button", name="已结束").click()
    expect(page.get_by_role("button", name="查看全部")).to_be_visible()
    page.get_by_role("button", name="查看全部").click()

    page.goto("/nurse/history", wait_until="domcontentloaded")
    page.wait_for_timeout(700)
    assert_no_overflow(page, errors, f"/nurse/history {width}px")
    expect(page.get_by_role("link", name="前往实时监测")).to_be_visible()
    expect(page.get_by_role("link", name="导入本地证据包")).to_be_visible()

    page.goto("/legal/privacy", wait_until="networkidle")
    assert_no_overflow(page, errors, f"/legal/privacy {width}px")


def check_sensor_live_pro(page, errors, width):
    page.goto("/sensor-live", wait_until="domcontentloaded")
    page.wait_for_timeout(1100)
    toggle = page.get_by_role("button", name="专业详情").first
    if not toggle.is_visible():
        toggle = page.get_by_role("button", name="查看专业详情").first
    toggle.click()
    page.wait_for_timeout(500)
    expect(page.get_by_text("关注优先级计算链路").first).to_be_visible()
    assert_no_overflow(page, errors, f"/sensor-live pro {width}px")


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
                height = 844 if width == 390 else 900
                ctx = browser.new_context(base_url=base, viewport={"width": width, "height": height}, service_workers="block")
                try:
                    page = ctx.new_page()
                    errors = []
                    page.on("pageerror", lambda e: errors.append(str(e)))

                    ctx.add_cookies([{"name": "tka-role", "value": "family", "url": base + "/"}])
                    check_family_console(page, errors, width)
                    check_family_profile(page, errors, width)
                    check_sensor_live_pro(page, errors, width)

                    ctx.add_cookies([{"name": "tka-role", "value": "nurse", "url": base + "/"}])
                    check_nurse_console(page, errors, width)
                    check_nurse_patient_record(page, errors, width)
                    check_appointments_history_legal(page, errors, width)
                    assert not errors, errors
                    print(f"PASS PM regression {width}px: family, profile, sensor-live pro, nurse, record, appointments, history, legal")
                finally:
                    ctx.close()
        finally:
            browser.close()


if __name__ == "__main__":
    main()
