"""E2E Playwright verification for 100-photo Koleksi pagination & Dynamic Windows Accent Color."""

from __future__ import annotations

import os
import subprocess
import sys
import time
import traceback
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


def assert_no_native_interactive(page: Page) -> None:
    forbidden = page.locator(
        "button, input, select, textarea, option, dialog, details, progress"
    )
    assert forbidden.count() == 0, f"Found forbidden native elements: {forbidden.count()}"


def get_css_var(page: Page, name: str) -> str:
    return page.evaluate(
        "(v) => getComputedStyle(document.documentElement).getPropertyValue(v).trim()",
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

            # 1. Collection with <= 100 items (28 demo items) should NOT show load-more button
            page.goto(BASE_URL, wait_until="networkidle")
            expect(page.get_by_test_id("gallery-view")).to_have_attribute("data-loaded-count", "28")
            assert page.get_by_test_id("collection-load-more-btn").count() == 0

            # 2. Collection with 3,500 photos caps initially at 100 and reveals "Tampilkan 100 foto lainnya"
            page.goto(f"{BASE_URL}/?mockCount=3500&winAccent=%23d94f30", wait_until="networkidle")
            gallery = page.get_by_test_id("gallery-view")
            expect(gallery).to_have_attribute("data-total-count", "3500")
            expect(gallery).to_have_attribute("data-loaded-count", "100")

            # Verify dynamic Windows wallpaper-derived accent color overrides --color-accent cleanly
            expect(page.locator("html")).to_have_attribute("data-accent", "system")
            assert get_css_var(page, "--color-accent").lower() == "#d94f30"

            # Scroll to bottom of virtual grid to reveal the load-more bar
            page.evaluate(
                """() => {
                    const grid = document.querySelector('[data-testid="virtual-photo-grid"]');
                    if (grid) grid.scrollTop = grid.scrollHeight;
                }"""
            )
            load_more_btn = page.get_by_test_id("collection-load-more-btn")
            expect(load_more_btn).to_be_visible()
            expect(load_more_btn).to_contain_text("Tampilkan 100 foto lainnya")
            expect(page.get_by_test_id("collection-load-more-meta")).to_contain_text(
                "Menampilkan 100 dari 3500 foto"
            )

            artifacts_dir = ROOT / "tests" / ".artifacts"
            artifacts_dir.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(artifacts_dir / "tahap12-load-more.png"))

            # Click "Tampilkan 100 foto lainnya" twice -> 200 -> 300 loaded while DOM stays virtualized
            load_more_btn.click()
            expect(gallery).to_have_attribute("data-loaded-count", "200")
            page.evaluate(
                """() => {
                    const grid = document.querySelector('[data-testid="virtual-photo-grid"]');
                    if (grid) grid.scrollTop = grid.scrollHeight;
                }"""
            )
            expect(page.get_by_test_id("collection-load-more-meta")).to_contain_text(
                "Menampilkan 200 dari 3500 foto"
            )
            load_more_btn.click()
            expect(gallery).to_have_attribute("data-loaded-count", "300")
            assert page.locator("[data-testid^='photo-tile-']").count() <= 90

            # 3. Verify Settings -> Appearance displays active dynamic accent + allows switching & restoring
            page.get_by_test_id("nav-item-settings").click()
            page.get_by_test_id("settings-tab-appearance").click()
            expect(page.get_by_test_id("accent-option-system")).to_have_attribute("aria-checked", "true")
            expect(page.get_by_text("Aktif: #D94F30")).to_be_visible()

            page.get_by_test_id("accent-option-teal").click()
            assert get_css_var(page, "--color-accent").lower() == "#0d9488"
            page.get_by_test_id("accent-option-system").click()
            assert get_css_var(page, "--color-accent").lower() == "#d94f30"

            assert_no_native_interactive(page)
            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 12 PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
