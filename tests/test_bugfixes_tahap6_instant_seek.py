"""TDD RED->GREEN verification for Tahap 6: Instant video timestamp scrubbing & preload=auto."""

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
            page.locator("[data-testid^='photo-tile-']").first.click()
            expect(page.get_by_test_id("video-player")).to_be_visible()
            page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); return Boolean(v && Number.isFinite(v.duration) && v.duration > 0.5); }",
                timeout=10000,
            )

            # 1. Active VideoPlayer must use preload="auto" for warm seek buffer
            preload_attr = page.get_by_test_id("video-element").get_attribute("preload")
            assert preload_attr == "auto", f"Expected preload='auto', got '{preload_attr}'"

            # Spy on currentTime setter & fastSeek calls during rapid scrubbing
            page.evaluate(
                """() => {
                    const v = document.querySelector('[data-testid="video-element"]');
                    window.__seekStats = { directSets: 0, fastSeeks: 0 };
                    const desc = Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype, 'currentTime');
                    Object.defineProperty(v, 'currentTime', {
                        configurable: true,
                        get() { return desc.get.call(this); },
                        set(val) {
                            window.__seekStats.directSets += 1;
                            return desc.set.call(this, val);
                        }
                    });
                    const origFast = v.fastSeek;
                    v.fastSeek = function(t) {
                        window.__seekStats.fastSeeks += 1;
                        if (typeof origFast === 'function') return origFast.call(this, t);
                        return desc.set.call(this, t);
                    };
                }"""
            )

            slider = page.get_by_test_id("video-seek-slider")
            box = slider.locator("..").bounding_box()
            assert box is not None

            # Drag rapidly across 12 steps from 10% to 85%
            start_x = box["x"] + box["width"] * 0.1
            end_x = box["x"] + box["width"] * 0.85
            y = box["y"] + box["height"] / 2

            page.mouse.move(start_x, y)
            page.mouse.down()
            for step_i in range(1, 13):
                nx = start_x + (end_x - start_x) * (step_i / 12.0)
                page.mouse.move(nx, y)
                page.wait_for_timeout(12)

            # While dragging, timecode UI must already show updated ~85% timestamp instantaneously
            tc_mid = page.get_by_test_id("video-timecode").inner_text()
            assert tc_mid != "00:00.0" and tc_mid != "00:00.1", (
                f"Expected instant preview timecode during drag, got '{tc_mid}'"
            )

            stats_mid = page.evaluate("() => window.__seekStats")
            total_mid_seeks = stats_mid["directSets"] + stats_mid["fastSeeks"]
            assert stats_mid["directSets"] == 0, f"Expected fastSeek during drag, got {stats_mid}"
            assert total_mid_seeks <= 9, (
                f"Rapid scrub flooded decoder with {total_mid_seeks} seeks over 13 steps: {stats_mid}"
            )

            page.mouse.up()
            page.wait_for_timeout(120)
            stats_after = page.evaluate("() => window.__seekStats")
            assert stats_after["directSets"] >= 1, (
                f"Expected exact final currentTime commit on drag release: {stats_after}"
            )

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 6 INSTANT SEEK PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
