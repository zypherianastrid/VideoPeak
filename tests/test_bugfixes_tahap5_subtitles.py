"""TDD RED->GREEN verification for Tahap 5: MKV & sidecar video subtitles."""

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
            # Open MKV video (MOVIE_03.mkv)
            page.locator("[data-testid^='photo-tile-']").last.click()
            expect(page.get_by_test_id("video-player")).to_be_visible()
            page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); return Boolean(v && Number.isFinite(v.duration) && v.duration > 0.5); }",
                timeout=10000,
            )

            # 1. Subtitle button must be visible and active by default for MKV with subtitle tracks
            sub_btn = page.get_by_test_id("video-subtitle-btn")
            expect(sub_btn).to_be_visible()
            expect(sub_btn).to_have_attribute("aria-pressed", "true")

            # 2. Seek into cue 1 range (0.05s - 0.9s) and verify caption overlay appears
            page.evaluate(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); if (v) v.currentTime = 0.3; }"
            )
            overlay = page.get_by_test_id("video-subtitle-overlay")
            expect(overlay).to_be_visible()
            assert len(overlay.inner_text().strip()) > 0

            # 3. Open subtitle popover & turn off subtitles -> overlay disappears
            sub_btn.click()
            popover = page.get_by_test_id("video-subtitle-popover")
            expect(popover).to_be_visible()
            page.get_by_test_id("video-subtitle-off").click()
            expect(overlay).to_be_hidden()
            expect(sub_btn).to_have_attribute("aria-pressed", "false")

            # 4. Press 'c' shortcut to toggle subtitles back on
            page.keyboard.press("c")
            expect(sub_btn).to_have_attribute("aria-pressed", "true")
            expect(overlay).to_be_visible()

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 5 SUBTITLES PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
