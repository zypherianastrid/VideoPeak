"""E2E Playwright verification for Vistra Tahap 1: design tokens, themes, and custom shell."""

from __future__ import annotations

import os
import subprocess
import sys
import time
import urllib.request
from pathlib import Path

from playwright.sync_api import Page, expect, sync_playwright

ROOT = Path(__file__).resolve().parent.parent
BASE_URL = "http://127.0.0.1:1420"


def wait_for_server(url: str, timeout_s: float = 20.0) -> None:
    deadline = time.time() + timeout_s
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as resp:
                if resp.status == 200:
                    return
        except Exception:
            time.sleep(0.25)
    raise TimeoutError(f"Vite dev server did not respond at {url} within {timeout_s}s")


def start_vite() -> subprocess.Popen[bytes]:
    npm_cmd = "npm.cmd" if os.name == "nt" else "npm"
    return subprocess.Popen(
        [npm_cmd, "run", "dev"],
        cwd=str(ROOT),
        stdout=subprocess.PIPE,
        stderr=subprocess.STDOUT,
    )


def get_css_var(page: Page, name: str) -> str:
    return page.evaluate(
        "(varName) => getComputedStyle(document.documentElement).getPropertyValue(varName).trim()",
        name,
    )


def run_tests() -> None:
    proc = start_vite()
    try:
        wait_for_server(BASE_URL)
        with sync_playwright() as p:
            browser = p.chromium.launch()
            page = browser.new_page(viewport={"width": 1280, "height": 800})
            errors: list[str] = []
            page.on("pageerror", lambda err: errors.append(str(err)))

            page.goto(BASE_URL, wait_until="networkidle")

            # 1. Zero native interactive HTML elements allowed
            forbidden = page.locator(
                "button, input, select, textarea, option, dialog, details, progress"
            )
            assert forbidden.count() == 0, f"Found forbidden native elements: {forbidden.count()}"

            # 2. Default Light theme & smooth motion design tokens
            assert page.locator("html").get_attribute("data-theme") == "light"
            assert get_css_var(page, "--color-bg-app").lower() == "#f4f5f7"
            assert get_css_var(page, "--color-bg-surface").lower() == "#ffffff"
            assert get_css_var(page, "--color-bg-elevated").lower() == "#eaecf0"
            assert get_css_var(page, "--color-border-subtle").lower() == "#dfe2e7"
            assert get_css_var(page, "--color-text-primary").lower() == "#16171a"
            assert get_css_var(page, "--color-text-muted").lower() == "#5f6672"
            assert get_css_var(page, "--color-accent").lower() == "#2563eb"
            assert get_css_var(page, "--duration-fast") == "240ms"
            assert get_css_var(page, "--duration-normal") == "300ms"
            assert get_css_var(page, "--ease-standard") == "cubic-bezier(0.22, 1, 0.36, 1)"

            # 3. Custom TitleBar dimensions & controls
            titlebar = page.get_by_test_id("titlebar")
            expect(titlebar).to_be_visible()
            tb_box = titlebar.bounding_box()
            assert tb_box is not None and tb_box["height"] == 40
            expect(page.get_by_test_id("titlebar-drag")).to_be_visible()
            expect(titlebar.get_by_text("Vistra")).to_be_visible()

            for test_id in ("win-minimize", "win-maximize", "win-close"):
                ctrl = page.get_by_test_id(test_id)
                expect(ctrl).to_be_visible()
                assert ctrl.get_attribute("role") == "button"
                assert ctrl.get_attribute("tabindex") == "0"
                box = ctrl.bounding_box()
                assert box is not None and box["width"] == 46 and box["height"] == 40

            # Keyboard focus & Enter on maximize control updates aria-pressed/title state in browser mode
            max_btn = page.get_by_test_id("win-maximize")
            max_btn.focus()
            page.keyboard.press("Enter")
            assert max_btn.get_attribute("data-maximized") == "true"
            page.get_by_test_id("titlebar-drag").dblclick()
            assert max_btn.get_attribute("data-maximized") == "false"

            # 4. Sidebar dimensions & exact nav items from Main.dc.html
            sidebar = page.get_by_test_id("sidebar")
            expect(sidebar).to_be_visible()
            sb_box = sidebar.bounding_box()
            assert sb_box is not None and sb_box["width"] == 220
            for label in ("Koleksi", "Folder", "Album", "Favorit", "Pengaturan"):
                nav = sidebar.get_by_role("tab", name=label)
                expect(nav).to_be_visible()
                nbox = nav.bounding_box()
                assert nbox is not None and nbox["height"] == 36

            # Navigate to Pengaturan via keyboard
            settings_tab = sidebar.get_by_role("tab", name="Pengaturan")
            settings_tab.focus()
            page.keyboard.press("Enter")
            assert settings_tab.get_attribute("aria-selected") == "true"

            # 5. Theme, Accent, Mica, and Reduced Motion toggles
            page.get_by_test_id("theme-option-dark").click()
            assert page.locator("html").get_attribute("data-theme") == "dark"
            assert get_css_var(page, "--color-text-primary").lower() == "#e8eaed"

            page.get_by_test_id("accent-option-teal").click()
            assert get_css_var(page, "--color-accent").lower() == "#2dd4a8"

            page.get_by_test_id("toggle-mica").click()
            assert page.locator("html").get_attribute("data-mica") == "false"

            page.get_by_test_id("toggle-reduced-motion").click()
            assert page.locator("html").get_attribute("data-reduced-motion") == "true"
            assert get_css_var(page, "--duration-normal") == "0ms"

            # Switch back to Light + System for default screenshot consistency
            page.get_by_test_id("toggle-reduced-motion").click()
            page.get_by_test_id("toggle-mica").click()
            page.get_by_test_id("theme-option-light").click()
            page.get_by_test_id("accent-option-blue").click()
            sidebar.get_by_role("tab", name="Koleksi").click()

            artifacts_dir = ROOT / "tests" / ".artifacts"
            artifacts_dir.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(artifacts_dir / "tahap1-shell.png"))

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 1 PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception as exc:
        print(f"TEST FAILED: {exc}", file=sys.stderr)
        sys.exit(1)
