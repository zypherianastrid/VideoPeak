"""Playwright E2E tests verifying VLC video player features and behaviors in Vistra."""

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
            page.get_by_test_id("media-filter-video").click()
            expect(page.locator("[data-testid^='photo-tile-']").first).to_be_visible()
            page.locator("[data-testid^='photo-tile-']").first.click()
            expect(page.get_by_test_id("video-player")).to_be_visible()

            page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); return Boolean(v && Number.isFinite(v.duration) && v.duration > 0.3); }",
                timeout=8000,
            )

            # 1. VLC Rate Shortcuts + OSD
            page.keyboard.press("]")
            expect(page.get_by_test_id("video-osd")).to_be_visible()
            expect(page.get_by_test_id("video-speed-select")).to_contain_text("1.25")
            page.keyboard.press("=")
            expect(page.get_by_test_id("video-speed-select")).to_contain_text("1.35")
            page.keyboard.press("Backspace")
            expect(page.get_by_test_id("video-speed-select")).to_contain_text("1")

            # 2. VLC Aspect & Crop Cycles
            page.keyboard.press("a")
            expect(page.get_by_test_id("video-osd")).to_contain_text("16:9")
            page.keyboard.press("Shift+c")
            expect(page.get_by_test_id("video-osd")).to_contain_text("16:9")

            # 3. VLC Effects + 10-band EQ & DSP Studio Panel
            page.get_by_test_id("video-advanced-toggle").click()
            adv = page.get_by_test_id("video-advanced-panel")
            expect(adv).to_be_visible()
            expect(adv).to_contain_text("Audio Boost")
            expect(page.get_by_test_id("video-brightness-slider")).to_be_visible()
            expect(page.get_by_test_id("video-eq-preset-select")).to_be_visible()
            expect(page.get_by_test_id("video-compressor-toggle")).to_be_visible()
            expect(page.get_by_test_id("video-stereo-mode")).to_be_visible()
            page.get_by_test_id("video-effects-tab-video").click()
            expect(page.get_by_test_id("video-hue-slider")).to_be_visible()
            expect(page.get_by_test_id("video-sharpen-slider")).to_be_visible()
            page.get_by_test_id("video-visual-reset").click()
            page.get_by_test_id("video-advanced-toggle").click()

            # 4. Bookmarks & Go-To-Time
            page.get_by_test_id("video-bookmark-btn").click()
            expect(page.get_by_test_id("video-bookmarks-popover")).to_be_visible()
            page.get_by_test_id("video-add-bookmark-btn").click()
            expect(page.locator("[data-testid^='bookmark-item-']")).to_have_count(1)
            page.get_by_test_id("video-bookmark-btn").click()

            page.keyboard.press("Control+g")
            expect(page.get_by_test_id("video-goto-dialog")).to_be_visible()
            page.keyboard.type("00:01")
            page.get_by_test_id("video-goto-submit").click()
            expect(page.get_by_test_id("video-goto-dialog")).to_be_hidden()

            # 5. Repeat Mode Cycle & Chapters on MKV
            expect(page.get_by_test_id("video-repeat-mode-btn")).to_be_visible()
            page.get_by_test_id("video-repeat-mode-btn").click()

            # Navigate to MOVIE_03.mkv (3rd video) for MKV chapters check
            for _ in range(2):
                if "MOVIE_03" in page.get_by_test_id("viewer-filename").inner_text():
                    break
                page.get_by_test_id("video-next-btn").click()
                page.wait_for_timeout(150)
            expect(page.get_by_test_id("viewer-filename")).to_contain_text("MOVIE_03")
            expect(page.get_by_test_id("video-chapters-btn")).to_be_visible()
            page.get_by_test_id("video-chapters-btn").click()
            expect(page.get_by_test_id("video-chapters-popover")).to_contain_text("Scene 1")
            page.get_by_test_id("video-chapters-btn").click()

            # 6. Subtitle sync shortcut & Secondary subtitle track
            page.keyboard.press("h")
            expect(page.get_by_test_id("video-osd")).to_be_visible()
            page.get_by_test_id("video-subtitle-btn").click()
            expect(page.get_by_test_id("sub-secondary-select")).to_be_visible()
            page.get_by_test_id("video-subtitle-btn").click()

            # 7. Short Right-click ContextMenu (<30px) vs Right-drag Gesture (>=30px)
            stage = page.get_by_test_id("video-stage")
            box = stage.bounding_box()
            assert box is not None
            cx = box["x"] + box["width"] * 0.5
            cy = box["y"] + box["height"] * 0.5
            page.mouse.click(cx, cy, button="right")
            expect(page.locator("[role='menu']")).to_be_visible()
            page.keyboard.press("Escape")

            # Right-drag > 80px triggers VLC gesture and suppresses menu
            page.mouse.move(cx - 50, cy)
            page.mouse.down(button="right")
            page.mouse.move(cx + 50, cy, steps=5)
            page.mouse.up(button="right")
            page.wait_for_timeout(80)
            assert page.locator("[role='menu']").count() == 0, (
                "Right-drag >= 30px must suppress context menu"
            )
            expect(page.get_by_test_id("video-osd")).to_be_visible()

            assert_no_native_interactive(page)
            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL VLC FEATURES PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
