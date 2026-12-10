"""TDD RED->GREEN verification for Tahap 3: Video Info Panel, SelectionToolbar guards & copy/terminology."""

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

            # 1. Albums empty state must say "Belum ada album", not "Tidak ada media"
            page.get_by_test_id("nav-item-albums").click()
            while page.locator("[aria-label^='Hapus album ']").count() > 0:
                page.locator("[aria-label^='Hapus album ']").first.click()
                page.wait_for_timeout(100)
            albums_empty = page.get_by_test_id("albums-empty-state")
            expect(albums_empty).to_be_visible()
            expect(albums_empty).to_contain_text("Belum ada album")

            # 2. Video selection hides Compare & Batch Edit and uses video/item wording
            page.get_by_test_id("nav-item-collection").click()
            page.get_by_test_id("media-filter-video").click()
            expect(page.locator("[data-testid^='photo-tile-']").first).to_be_visible()

            tiles = page.locator("[data-testid^='photo-tile-']")
            tiles.nth(0).click(modifiers=["Control"])
            tiles.nth(1).click(modifiers=["Control"])
            expect(page.get_by_test_id("selection-toolbar")).to_be_visible()
            expect(page.get_by_test_id("bulk-compare-btn")).to_be_hidden()
            expect(page.get_by_test_id("bulk-batch-edit-btn")).to_be_hidden()

            page.get_by_test_id("bulk-delete-btn").click()
            dlg = page.get_by_test_id("delete-confirm-dialog")
            expect(dlg).to_be_visible()
            dlg_text = dlg.inner_text()
            assert "Hapus foto" not in dlg_text, f"Delete dialog still says 'foto' for videos: {dlg_text}"
            page.get_by_test_id("delete-confirm-btn").click()
            expect(page.get_by_text("2 video dipindahkan ke Recycle Bin")).to_be_visible()

            # 3. Video Info Panel shows real video dimensions & Durasi/Format, hides EXIF & fake Histogram
            page.locator("[data-testid^='photo-tile-']").first.click()
            expect(page.get_by_test_id("video-player")).to_be_visible()
            page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); return Boolean(v && v.videoWidth > 0 && Number.isFinite(v.duration) && v.duration > 0); }",
                timeout=10000,
            )
            page.get_by_test_id("video-info-btn").click()
            info_panel = page.get_by_test_id("viewer-info-panel")
            expect(info_panel).to_be_visible()
            info_text = info_panel.inner_text()
            assert "0 × 0" not in info_text, f"Video info panel still shows 0 x 0: {info_text}"
            assert "160 × 90" in info_text, f"Expected real video dimensions 160 × 90: {info_text}"
            assert "Durasi" in info_text and "Format" in info_text, (
                f"Expected Durasi and Format in video info panel: {info_text}"
            )
            for photo_only in ("Kamera", "Lensa", "Eksposur", "Histogram"):
                assert photo_only not in info_text, (
                    f"Video info panel should not render '{photo_only}': {info_text}"
                )

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 3 INFO & COPY PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
