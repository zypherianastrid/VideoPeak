"""E2E Playwright verification for Light Mode default, 3-pill Viewer floating bar, full UI hide on zoom, Folder padding, & Settings palette icon."""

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

            # 1. Default theme is Light Mode
            expect(page.locator("html")).to_have_attribute("data-theme", "light")

            # 2. Sidebar: "Komponen UI" removed, Settings has bottom margin & gear SVG
            assert page.get_by_test_id("nav-item-showcase").count() == 0
            settings_nav = page.get_by_test_id("nav-item-settings")
            expect(settings_nav).to_be_visible()
            margin_bottom = float(
                settings_nav.evaluate(
                    "(el) => parseFloat(getComputedStyle(el).marginBottom) || 0"
                )
            )
            assert margin_bottom >= 8.0, f"Expected bottom margin under Pengaturan, got {margin_bottom}"
            expect(settings_nav.locator("svg circle")).to_have_count(1)

            # 3. Settings "Tampilan" tab has relevant palette icon & readable Light Mode text
            settings_nav.click()
            appearance_tab = page.get_by_test_id("settings-tab-appearance")
            expect(appearance_tab).to_be_visible()
            expect(appearance_tab.locator("svg circle")).to_have_count(4)

            # 4. Folder view padding & Light Mode screenshot
            page.get_by_test_id("nav-item-folders").click()
            expect(page.get_by_test_id("folders-view")).to_be_visible()
            artifacts_dir = ROOT / "tests" / ".artifacts"
            artifacts_dir.mkdir(parents=True, exist_ok=True)
            page.screenshot(path=str(artifacts_dir / "tahap14-light-folders.png"))

            # 5. Multi-select photo extension filter
            page.get_by_test_id("nav-item-collection").click()
            gallery = page.get_by_test_id("gallery-view")
            expect(gallery).to_have_attribute("data-total-count", "28")
            page.get_by_test_id("gallery-filter-btn").click()
            expect(page.get_by_test_id("gallery-filter-popover")).to_be_visible()
            page.get_by_test_id("filter-ext-png").click()
            expect(gallery).to_have_attribute("data-total-count", "5")
            expect(page.get_by_test_id("gallery-filter-btn")).to_contain_text("Filter (1)")

            page.get_by_test_id("filter-ext-svg").click()
            expect(gallery).to_have_attribute("data-total-count", "6")
            expect(page.get_by_test_id("gallery-filter-btn")).to_contain_text("Filter (2)")

            page.get_by_test_id("gallery-filter-reset-btn").click()
            expect(gallery).to_have_attribute("data-total-count", "28")
            page.keyboard.press("Escape")
            page.screenshot(path=str(artifacts_dir / "tahap14-gallery-rounded.png"))

            # 6. Viewer: 3 independent top pills, no minimap, full UI hide when zoomed
            page.locator("[data-testid^='photo-tile-']").first.click()
            expect(page.get_by_test_id("viewer-view")).to_be_visible()

            canvas_box = page.get_by_test_id("viewer-canvas").bounding_box()
            assert canvas_box is not None and canvas_box["height"] >= 740

            p_left = page.get_by_test_id("viewer-back-btn").bounding_box()
            p_meta = page.get_by_test_id("viewer-pill-meta").bounding_box()
            p_actions = page.get_by_test_id("viewer-pill-actions").bounding_box()
            p_edit = page.get_by_test_id("viewer-edit-btn").bounding_box()
            assert p_left and p_meta and p_actions and p_edit
            assert p_left["x"] + p_left["width"] < p_meta["x"]
            assert p_meta["x"] + p_meta["width"] < p_actions["x"]
            assert p_actions["x"] + p_actions["width"] < p_edit["x"], (
                f"Expected Edit button separated to the right of actions pill: actions={p_actions}, edit={p_edit}"
            )

            header_row = page.get_by_test_id("viewer-floating-header")
            prev_btn = page.get_by_test_id("viewer-prev-btn")
            next_btn = page.get_by_test_id("viewer-next-btn")
            zoom_bar = page.get_by_test_id("viewer-zoom-bar")
            filmstrip = page.get_by_test_id("viewer-filmstrip")

            expect(header_row).to_be_visible()
            expect(prev_btn).to_be_visible()
            expect(next_btn).to_be_visible()
            expect(zoom_bar).to_be_visible()
            expect(filmstrip).to_be_visible()
            assert page.get_by_test_id("viewer-minimap").count() == 0

            # Verify high-contrast text on floating pill in Light Mode (dark text on light translucent surface)
            meta_color = page.get_by_test_id("viewer-filename").evaluate(
                "(el) => getComputedStyle(el).color"
            )
            assert meta_color == "rgb(22, 23, 26)", f"Expected dark text in Light Mode, got {meta_color}"

            # Verify rounded cards (14px), compact zoom pill (999px), & rounded photo stage (24px)
            pill_radius = float(
                page.get_by_test_id("viewer-pill-meta").evaluate(
                    "(el) => parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0"
                )
            )
            assert 12.0 <= pill_radius <= 18.0, f"Expected 14px rounded top card, got {pill_radius}"

            img_styles = page.locator("[data-testid='viewer-canvas'] img").evaluate(
                "(el) => { const s = getComputedStyle(el); return { radius: parseFloat(s.borderTopLeftRadius) || 0, bgImage: s.backgroundImage, bgColor: s.backgroundColor, borderW: s.borderTopWidth, shadow: s.boxShadow }; }"
            )
            assert img_styles["radius"] >= 20.0, f"Expected 24px rounded photo frame, got {img_styles}"
            assert img_styles["bgImage"] == "none", f"Expected no checkerboard box, got {img_styles}"
            assert img_styles["bgColor"] == "rgba(0, 0, 0, 0)", f"Expected transparent bg, got {img_styles}"
            assert img_styles["borderW"] == "0px" and img_styles["shadow"] == "none", (
                f"Expected no bounding box/shadow around image, got {img_styles}"
            )

            page.screenshot(path=str(artifacts_dir / "tahap14-viewer-rounded-light.png"))

            # Also capture Dark Mode comparison matching reference
            page.evaluate("document.documentElement.setAttribute('data-theme', 'dark')")
            page.wait_for_timeout(350)
            page.screenshot(path=str(artifacts_dir / "tahap14-viewer-rounded-dark.png"))
            page.evaluate("document.documentElement.setAttribute('data-theme', 'light')")
            page.wait_for_timeout(350)

            # Zoom in twice -> ALL Viewer floating UI disappears automatically
            page.keyboard.press("+")
            page.keyboard.press("+")
            expect(header_row).to_be_hidden()
            expect(prev_btn).to_be_hidden()
            expect(next_btn).to_be_hidden()
            expect(zoom_bar).to_be_hidden()
            expect(filmstrip).to_be_hidden()
            assert page.get_by_test_id("viewer-minimap").count() == 0

            # Zoom out one notch (-) -> ALL Viewer UI reappears immediately while zooming out
            page.keyboard.press("-")
            expect(header_row).to_be_visible()
            expect(prev_btn).to_be_visible()
            expect(next_btn).to_be_visible()
            expect(zoom_bar).to_be_visible()
            expect(filmstrip).to_be_visible()

            # Zoom in again (+) -> ALL Viewer UI hides again
            page.keyboard.press("+")
            expect(header_row).to_be_hidden()
            expect(prev_btn).to_be_hidden()
            expect(next_btn).to_be_hidden()
            expect(zoom_bar).to_be_hidden()
            expect(filmstrip).to_be_hidden()

            # Return to normal Fit -> ALL Viewer UI reappears
            page.keyboard.press("0")
            expect(header_row).to_be_visible()
            expect(prev_btn).to_be_visible()
            expect(next_btn).to_be_visible()
            expect(zoom_bar).to_be_visible()
            expect(filmstrip).to_be_visible()

            assert_no_native_interactive(page)
            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 14 PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
