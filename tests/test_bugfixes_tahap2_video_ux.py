"""TDD RED->GREEN verification for Tahap 2: Video grid placeholder, tooltips & codec error UX."""

from __future__ import annotations

import os
import subprocess
import sys
import time
import traceback
import urllib.request
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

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

            # 1. Grid must never mount <video> decoders for video tiles
            grid_video_count = page.locator("[data-testid='virtual-photo-grid'] video").count()
            assert grid_video_count == 0, (
                f"Expected 0 <video> elements inside grid, found {grid_video_count}"
            )

            # 2. On thumbnail <img> error, tile renders crisp placeholder instead of blank box
            first_img = page.locator("[data-testid='virtual-photo-grid'] img").first
            first_img.dispatch_event("error")
            placeholder = page.locator("[data-testid^='video-thumb-placeholder-']").first
            expect(placeholder).to_be_visible()

            # 3. Open VideoPlayer and verify control tooltips
            page.locator("[data-testid^='photo-tile-']").first.click()
            expect(page.get_by_test_id("video-player")).to_be_visible()

            tooltip_ids = [
                "video-play-btn",
                "video-skip-back",
                "video-skip-forward",
                "video-mute-btn",
                "video-step-back",
                "video-step-forward",
                "video-speed-select",
                "video-ab-set-a",
                "video-ab-set-b",
                "video-loop-toggle",
                "video-advanced-toggle",
                "video-capture-btn",
                "video-pip-btn",
                "video-fullscreen-btn",
                "video-hide-ui-btn",
            ]
            for tid in tooltip_ids:
                title = page.get_by_test_id(tid).get_attribute("title")
                assert title and len(title.strip()) > 0, (
                    f"Control '{tid}' must have a descriptive title tooltip"
                )

            # 4. On video codec error, error card is visible & playback dock/seekbar are hidden
            page.get_by_test_id("video-element").dispatch_event("error")
            expect(page.get_by_test_id("video-codec-fallback")).to_be_visible()
            expect(page.get_by_test_id("video-play-btn")).to_be_hidden()
            expect(page.get_by_test_id("video-seek-slider")).to_be_hidden()

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 2 VIDEO UX PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
