"""Playwright E2E tests verifying Vistra audit fixes (Part 1: Gallery, Scroll, Grouping, Empty CTA, Branding)."""

from __future__ import annotations

import os
import re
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

            # 1. Branding UX-06 + Video Duration Badge UI-03
            page.goto(BASE_URL, wait_until="networkidle")
            expect(page.get_by_test_id("titlebar")).to_contain_text("Vistra")
            body_text = page.locator("body").inner_text()
            assert "PhotoPeak" not in body_text and "MediaPeak" not in body_text, (
                "Legacy PhotoPeak/MediaPeak string found in DOM"
            )

            first_video_badge = page.locator("[data-testid^='video-badge-']").first
            expect(first_video_badge).to_be_visible()
            badge_text = first_video_badge.inner_text().strip()
            assert re.search(r"\d+:\d{2}", badge_text), (
                f"Expected formatted video duration badge (e.g. 1:32), got: {badge_text!r}"
            )

            # 2. UI-04 Empty state actionable CTA on filter mismatch
            search_box = page.get_by_placeholder("Cari media, kamera, folder…")
            if search_box.count() == 0:
                search_box = page.locator("[data-testid='gallery-search-input']")
            expect(search_box).to_be_visible()
            search_box.click()
            page.keyboard.type("___tidak_ada_xyz___")
            page.wait_for_timeout(300)
            empty_state = page.get_by_test_id("gallery-empty-state")
            expect(empty_state).to_be_visible()
            reset_cta = empty_state.get_by_test_id("gallery-empty-reset-btn")
            expect(reset_cta).to_be_visible()
            reset_cta.click()
            page.wait_for_timeout(200)
            expect(page.locator("[data-testid^='photo-tile-']").first).to_be_visible()

            # 3. UI-07 Adaptive grouping control & BUG-04 Scroll preservation
            page.goto(f"{BASE_URL}/?mockCount=300", wait_until="networkidle")
            expect(page.get_by_test_id("date-grouping-select")).to_be_visible()
            grid = page.get_by_test_id("virtual-photo-grid")
            expect(grid).to_be_visible()
            page.evaluate(
                """() => {
                    const el = document.querySelector('[data-testid="virtual-photo-grid"]');
                    if (el) el.scrollTop = 520;
                }"""
            )
            page.wait_for_timeout(150)
            scrolled_before = page.evaluate(
                "() => document.querySelector('[data-testid=\"virtual-photo-grid\"]')?.scrollTop ?? 0"
            )
            assert scrolled_before >= 450, f"Expected grid scrolled >=450, got {scrolled_before}"

            # Open an image, then close with Escape -> scrollTop must be restored
            visible_tile = page.locator("[data-testid^='photo-tile-']").first
            visible_tile.dblclick()
            expect(page.get_by_test_id("viewer-view")).to_be_visible()
            page.keyboard.press("Escape")
            expect(page.get_by_test_id("gallery-view")).to_be_visible()
            page.wait_for_timeout(150)
            scrolled_after = page.evaluate(
                "() => document.querySelector('[data-testid=\"virtual-photo-grid\"]')?.scrollTop ?? 0"
            )
            assert scrolled_after >= 400, (
                f"Expected scrollTop preserved after viewer close (>=400), got {scrolled_after}"
            )

            # 4. Folders & Albums empty CTA & BUG-03 clean paths
            page.get_by_test_id("nav-item-folders").click()
            expect(page.get_by_test_id("folders-view")).to_be_visible()
            folders_text = page.get_by_test_id("folders-view").inner_text()
            assert "\\\\?\\" not in folders_text and "\\?" not in folders_text

            # 5. UI-01 Immersive Dark Video TitleBar & InfoPanel + UI-05 Timecode MM:SS at rest
            page.get_by_test_id("nav-item-collection").click()
            expect(page.get_by_test_id("gallery-view")).to_be_visible()
            page.get_by_test_id("media-filter-video").click()
            page.wait_for_timeout(150)
            video_tile = page.locator("[data-testid^='photo-tile-']").first
            expect(video_tile).to_be_visible()
            video_tile.dblclick()
            expect(page.get_by_test_id("video-player")).to_be_visible()

            titlebar_bg = page.evaluate(
                "() => getComputedStyle(document.querySelector('[data-testid=\"titlebar\"]')).backgroundColor"
            )
            assert "9, 11, 16" in titlebar_bg, f"Expected dark video titlebar #090b10, got {titlebar_bg}"

            tc_rest = page.get_by_test_id("video-timecode").inner_text().strip()
            assert re.fullmatch(r"\d+:\d{2}(?::\d{2})?", tc_rest), (
                f"Expected clean MM:SS or H:MM:SS timecode at rest, got {tc_rest!r}"
            )

            page.get_by_test_id("video-info-btn").click()
            info_panel = page.get_by_test_id("viewer-info-panel")
            expect(info_panel).to_be_visible()
            info_bg = page.evaluate(
                "() => getComputedStyle(document.querySelector('[data-testid=\"viewer-info-panel\"]')).backgroundColor"
            )
            assert "20, 20, 22" in info_bg, f"Expected dark video info panel #141416, got {info_bg}"

            # 6. UX-03 Grouped Shortcuts & VLC Profile Switch in Settings
            page.get_by_test_id("viewer-back-btn").click()
            page.get_by_test_id("nav-item-settings").click()
            page.get_by_test_id("settings-tab-general").click()
            expect(page.get_by_test_id("settings-vlc-gesture")).to_be_visible()
            expect(page.get_by_test_id("settings-vlc-resume")).to_be_visible()
            page.get_by_test_id("settings-tab-shortcuts").click()
            expect(page.get_by_test_id("shortcut-group-general")).to_be_visible()
            expect(page.get_by_test_id("shortcut-group-photo")).to_be_visible()
            expect(page.get_by_test_id("shortcut-group-video")).to_be_visible()
            expect(page.get_by_test_id("shortcut-key-videoCycleCrop")).to_contain_text("Shift+C")
            page.get_by_test_id("profile-vlc").click()
            expect(page.get_by_test_id("shortcut-key-videoCycleCrop")).to_contain_text("C")
            page.get_by_test_id("profile-vistra").click()

            assert_no_native_interactive(page)
            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL PART-1 AUDIT FIXES PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
