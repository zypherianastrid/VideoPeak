"""TDD RED->GREEN verification for Tahap 1: Grid virtualization, scroll/sticky sync & video image-preload leak."""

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

            # Spy on Image().src assignments to catch video full-file preload/histogram leaks
            page.add_init_script(
                """() => {
                    window.__imageSrcLoads = [];
                    const OrigImage = window.Image;
                    window.Image = function(...args) {
                        const img = new OrigImage(...args);
                        const desc = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
                        if (desc && desc.set) {
                            Object.defineProperty(img, 'src', {
                                configurable: true,
                                get() { return desc.get.call(this); },
                                set(val) {
                                    window.__imageSrcLoads.push(String(val));
                                    return desc.set.call(this, val);
                                }
                            });
                        }
                        return img;
                    };
                }"""
            )

            # 1. Verify VirtualizedDateGrid is actually scrollable & bounded in viewport
            page.goto(f"{BASE_URL}/?mockCount=3500", wait_until="networkidle")
            expect(page.get_by_test_id("gallery-view")).to_have_attribute("data-loaded-count", "100")

            grid_metrics = page.evaluate(
                """() => {
                    const g = document.querySelector('[data-testid="virtual-photo-grid"]');
                    return g ? { clientHeight: g.clientHeight, scrollHeight: g.scrollHeight } : null;
                }"""
            )
            assert grid_metrics is not None
            assert grid_metrics["clientHeight"] < 850, (
                f"virtual-photo-grid expanded beyond viewport: {grid_metrics}"
            )
            assert grid_metrics["scrollHeight"] > grid_metrics["clientHeight"] + 500, (
                f"virtual-photo-grid must be scrollable, got {grid_metrics}"
            )

            initial_tile_count = page.locator("[data-testid^='photo-tile-']").count()
            assert initial_tile_count <= 70, (
                f"Expected virtualized DOM tiles <= 70, got {initial_tile_count}"
            )

            sticky_before = page.get_by_test_id("sticky-date-header").inner_text()
            page.evaluate(
                """() => {
                    const g = document.querySelector('[data-testid="virtual-photo-grid"]');
                    if (g) g.scrollTop = Math.floor(g.scrollHeight * 0.65);
                }"""
            )
            page.wait_for_timeout(150)

            actual_scroll_top = page.evaluate(
                "() => document.querySelector('[data-testid=\"virtual-photo-grid\"]')?.scrollTop ?? 0"
            )
            assert actual_scroll_top > 500, f"virtual-photo-grid did not scroll: {actual_scroll_top}"

            sticky_after = page.get_by_test_id("sticky-date-header").inner_text()
            assert sticky_after != sticky_before, (
                f"Sticky header failed to update on scroll: still '{sticky_after}'"
            )

            # 2. Verify opening a video + opening Info panel never loads video URI into new Image()
            page.goto(BASE_URL, wait_until="networkidle")
            page.evaluate("() => { window.__imageSrcLoads = []; }")
            page.get_by_test_id("media-filter-video").click()
            page.locator("[data-testid^='photo-tile-']").first.click()
            expect(page.get_by_test_id("video-player")).to_be_visible()

            page.get_by_test_id("video-info-btn").click()
            expect(page.get_by_test_id("viewer-info-panel")).to_be_visible()
            page.wait_for_timeout(150)

            leaked_video_srcs = page.evaluate(
                "() => window.__imageSrcLoads.filter(s => s.startsWith('data:video/'))"
            )
            assert len(leaked_video_srcs) == 0, (
                f"Video URI must never be loaded via new Image(): {leaked_video_srcs}"
            )

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 1 PERF PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
