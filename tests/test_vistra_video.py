"""E2E Playwright verification for Vistra Rebrand, Video Extensions & Advanced Video Mode."""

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
            context = browser.new_context(viewport={"width": 1440, "height": 900}, accept_downloads=True)
            page = context.new_page()
            errors: list[str] = []
            page.on("pageerror", lambda err: errors.append(str(err)))

            page.goto(BASE_URL, wait_until="networkidle")

            # 1. Rebrand checks
            assert page.title() == "Vistra", f"Expected title 'Vistra', got '{page.title()}'"
            titlebar_text = page.get_by_test_id("titlebar").inner_text()
            assert (
                "Vistra" in titlebar_text
                and "PhotoPeak" not in titlebar_text
                and "MediaPeak" not in titlebar_text
            ), f"Unexpected titlebar text: {titlebar_text}"

            # 2. Gallery media type filter & video items
            expect(page.get_by_test_id("media-filter-all")).to_be_visible()
            expect(page.get_by_test_id("media-filter-photo")).to_be_visible()
            expect(page.get_by_test_id("media-filter-video")).to_be_visible()

            page.get_by_test_id("media-filter-video").click()
            video_badges = page.locator("[data-testid^='video-badge-']")
            expect(video_badges.first).to_be_visible()

            # 3. Open video item -> VideoPlayer mounts with zero native controls
            page.locator("[data-testid^='photo-tile-']").first.click()
            expect(page.get_by_test_id("viewer-view")).to_be_visible()
            expect(page.get_by_test_id("video-player")).to_be_visible()

            has_native_controls = page.evaluate(
                "() => Boolean(document.querySelector('[data-testid=\"video-element\"]')?.controls)"
            )
            assert not has_native_controls, "Native <video controls> must be disabled"

            expect(page.get_by_test_id("video-play-btn")).to_be_visible()
            expect(page.get_by_test_id("video-mute-btn")).to_be_visible()
            expect(page.get_by_test_id("video-seek-slider")).to_be_visible()
            expect(page.get_by_test_id("video-timecode")).to_be_visible()

            # 3b. Verify real video metadata loaded in browser demo mode
            page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); return Boolean(v && Number.isFinite(v.duration) && v.duration > 0.5 && v.videoWidth === 160); }",
                timeout=10000,
            )

            # 3c. Verify play/pause toggle works on real video
            page.get_by_test_id("video-play-btn").click()
            page.wait_for_function(
                "() => !document.querySelector('[data-testid=\"video-element\"]')?.paused",
                timeout=5000,
            )
            page.get_by_test_id("video-play-btn").click()
            page.wait_for_function(
                "() => Boolean(document.querySelector('[data-testid=\"video-element\"]')?.paused)",
                timeout=5000,
            )

            # 3d. Verify Favorite, Info Panel, and Prev/Next navigation in VideoPlayer
            fav_btn = page.get_by_test_id("video-fav-btn")
            expect(fav_btn).to_be_visible()
            fav_cls_before = fav_btn.get_attribute("class") or ""
            fav_btn.click()
            page.wait_for_function(
                "(before) => (document.querySelector('[data-testid=\"video-fav-btn\"]')?.getAttribute('class') || '') !== before",
                arg=fav_cls_before,
                timeout=5000,
            )

            page.get_by_test_id("video-info-btn").click()
            expect(page.get_by_test_id("viewer-info-panel")).to_be_visible()
            page.get_by_test_id("video-info-btn").click()

            first_name = page.get_by_test_id("viewer-filename").inner_text()
            expect(page.get_by_test_id("video-next-btn")).to_be_visible()
            page.get_by_test_id("video-next-btn").click()
            second_name = page.get_by_test_id("viewer-filename").inner_text()
            assert second_name != first_name, f"Expected next video, still on {first_name}"
            page.get_by_test_id("video-prev-btn").click()
            assert page.get_by_test_id("viewer-filename").inner_text() == first_name

            # 4. Toggle Advanced Video Mode
            page.get_by_test_id("video-advanced-toggle").click()
            expect(page.get_by_test_id("video-advanced-panel")).to_be_visible()
            expect(page.get_by_test_id("video-visual-reset")).to_be_visible()
            expect(page.get_by_test_id("video-step-back")).to_be_visible()
            expect(page.get_by_test_id("video-step-forward")).to_be_visible()
            expect(page.get_by_test_id("video-speed-select")).to_be_visible()
            expect(page.get_by_test_id("video-ab-set-a")).to_be_visible()
            expect(page.get_by_test_id("video-ab-set-b")).to_be_visible()
            expect(page.get_by_test_id("video-loop-toggle")).to_be_visible()
            expect(page.get_by_test_id("video-boost-slider")).to_be_visible()
            expect(page.get_by_test_id("video-brightness-slider")).to_be_visible()
            expect(page.get_by_test_id("video-contrast-slider")).to_be_visible()
            expect(page.get_by_test_id("video-saturation-slider")).to_be_visible()
            expect(page.get_by_test_id("video-capture-btn")).to_be_visible()
            expect(page.get_by_test_id("video-pip-btn")).to_be_visible()
            expect(page.get_by_test_id("video-fullscreen-btn")).to_be_visible()

            # Test A-B markers & auto-ordering when B < A
            page.evaluate(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); if (v) v.currentTime = 0.8; }"
            )
            page.get_by_test_id("video-ab-set-a").click()
            page.evaluate(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); if (v) v.currentTime = 0.2; }"
            )
            page.get_by_test_id("video-ab-set-b").click()
            assert page.get_by_test_id("video-ab-set-a").get_attribute("aria-pressed") == "true"
            assert page.get_by_test_id("video-ab-set-b").get_attribute("aria-pressed") == "true"
            assert page.get_by_test_id("video-loop-toggle").get_attribute("aria-pressed") == "true"

            # Test rotation transform via shortcut 'r' & reset button + PNG frame capture
            page.keyboard.press("r")
            rot_val = page.get_by_test_id("video-element").evaluate(
                "el => el.style.transform"
            )
            assert "90deg" in rot_val, f"Expected 90deg transform on video, got '{rot_val}'"
            page.get_by_test_id("video-visual-reset").click()
            rot_reset = page.get_by_test_id("video-element").evaluate(
                "el => el.style.transform"
            )
            assert "0deg" in rot_reset, f"Expected reset 0deg transform, got '{rot_reset}'"

            with page.expect_download() as dl_info:
                page.get_by_test_id("video-capture-btn").click()
            dl = dl_info.value
            assert dl.suggested_filename.endswith("_frame.png"), (
                f"Unexpected capture filename: {dl.suggested_filename}"
            )

            # Test manual Hide UI button & 10s seek shortcuts while UI hidden
            page.get_by_test_id("video-hide-ui-btn").click()
            assert page.get_by_test_id("video-player").get_attribute("data-ui-hidden") == "true"
            page.evaluate(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); if (v) v.currentTime = 0.0; }"
            )
            page.keyboard.press("ArrowRight")
            t_after_fwd = page.evaluate(
                "() => document.querySelector('[data-testid=\"video-element\"]')?.currentTime ?? 0"
            )
            assert t_after_fwd > 0.5, f"Expected ArrowRight seek while UI hidden, got {t_after_fwd}"
            page.keyboard.press("ArrowLeft")
            t_after_back = page.evaluate(
                "() => document.querySelector('[data-testid=\"video-element\"]')?.currentTime ?? 0"
            )
            assert t_after_back < 0.2, f"Expected ArrowLeft seek back while UI hidden, got {t_after_back}"
            page.keyboard.press("u")
            assert page.get_by_test_id("video-player").get_attribute("data-ui-hidden") == "false"

            # Bugfix regression: Hide UI button -> pressing Escape must immediately reveal UI without exiting player
            # (both when Effects panel was open behind hidden overlay and when no panel is open)
            page.get_by_test_id("video-hide-ui-btn").click()
            assert page.get_by_test_id("video-player").get_attribute("data-ui-hidden") == "true"
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
            expect(page.get_by_test_id("video-player")).to_be_visible()
            assert page.get_by_test_id("video-player").get_attribute("data-ui-hidden") == "false"

            # Close Effects panel via Escape, then verify Hide UI -> Escape reveals UI without exiting player
            page.keyboard.press("Escape")
            page.wait_for_timeout(80)
            expect(page.get_by_test_id("video-advanced-panel")).to_have_count(0)
            page.get_by_test_id("video-hide-ui-btn").click()
            assert page.get_by_test_id("video-player").get_attribute("data-ui-hidden") == "true"
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
            expect(page.get_by_test_id("video-player")).to_be_visible()
            assert page.get_by_test_id("video-player").get_attribute("data-ui-hidden") == "false"

            # Test Fullscreen layout: player fills viewport & bottom controls stay inside viewport
            page.get_by_test_id("video-fullscreen-btn").click()
            page.wait_for_timeout(150)
            vp_h = page.viewport_size["height"]
            player_box = page.get_by_test_id("video-player").bounding_box()
            dock_box = page.get_by_test_id("video-play-btn").bounding_box()
            assert player_box is not None and abs(player_box["height"] - vp_h) <= 1, (
                f"Expected fullscreen video-player height {vp_h}, got {player_box}"
            )
            assert dock_box is not None and dock_box["y"] + dock_box["height"] <= vp_h, (
                f"Bottom video controls clipped outside viewport {vp_h}: {dock_box}"
            )
            page.keyboard.press("F11")
            page.wait_for_timeout(150)
            assert page.get_by_test_id("video-fullscreen-btn").get_attribute("aria-pressed") == "false"
            page.keyboard.press("F11")
            page.wait_for_timeout(150)
            assert page.get_by_test_id("video-fullscreen-btn").get_attribute("aria-pressed") == "true"

            # Bugfix regression: while fullscreen & UI hidden, 1st Escape shows UI (stays fullscreen), 2nd Escape exits fullscreen
            page.get_by_test_id("video-hide-ui-btn").click()
            assert page.get_by_test_id("video-player").get_attribute("data-ui-hidden") == "true"
            page.keyboard.press("Escape")
            page.wait_for_timeout(100)
            expect(page.get_by_test_id("video-player")).to_be_visible()
            assert page.get_by_test_id("video-player").get_attribute("data-ui-hidden") == "false"
            assert page.get_by_test_id("video-fullscreen-btn").get_attribute("aria-pressed") == "true"
            page.keyboard.press("Escape")
            page.wait_for_timeout(150)
            assert page.get_by_test_id("video-fullscreen-btn").get_attribute("aria-pressed") == "false"

            # Test Photo Viewer: filmstrip video thumbnail + click empty space outside photo returns to gallery
            page.get_by_test_id("viewer-back-btn").click()
            expect(page.get_by_test_id("gallery-view")).to_be_visible()
            page.get_by_test_id("media-filter-photo").click()
            page.locator("[data-testid^='photo-tile-']").first.click()
            expect(page.get_by_test_id("viewer-canvas")).to_be_visible()
            filmstrip = page.get_by_test_id("viewer-filmstrip")
            if filmstrip.is_visible():
                assert filmstrip.locator("video").count() >= 1 or filmstrip.locator("img").count() >= 1
            canvas_box = page.get_by_test_id("viewer-canvas").bounding_box()
            assert canvas_box is not None
            page.mouse.click(canvas_box["x"] + 120, canvas_box["y"] + 120)
            expect(page.get_by_test_id("gallery-view")).to_be_visible()

            # Test empty state shows "Tidak ada media"
            page.get_by_test_id("gallery-search-input").fill("__NO_MATCH_XYZ_999__")
            expect(page.get_by_text("Tidak ada media")).to_be_visible()
            page.get_by_test_id("gallery-search-clear").click()

            assert_no_native_interactive(page)
            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL VISTRA VIDEO MODE PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
