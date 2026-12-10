"""Verification for Opsi 1: dedicated MediaPeak Picture-in-Picture window & player sync."""

from __future__ import annotations

import os
import subprocess
import sys
import time
import traceback
import urllib.parse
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
            mkv_tile = page.locator("[data-testid^='photo-tile-']").last
            tile_testid = mkv_tile.get_attribute("data-testid") or ""
            mkv_id = tile_testid.removeprefix("photo-tile-")
            assert mkv_id.isdigit(), f"Unexpected MKV tile testid: {tile_testid}"

            mkv_tile.click()
            expect(page.get_by_test_id("video-player")).to_be_visible()
            page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); return Boolean(v && Number.isFinite(v.duration) && v.duration > 0.5); }",
                timeout=10000,
            )

            # Seek to 0.3s in main viewer, then open PiP
            page.evaluate(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); if (v) v.currentTime = 0.3; }"
            )
            pip_btn = page.get_by_test_id("video-pip-btn")
            expect(pip_btn).to_be_visible()
            pip_btn.click()

            pip_win = page.get_by_test_id("pip-window")
            expect(pip_win).to_be_visible()
            expect(pip_btn).to_have_attribute("aria-pressed", "true")
            page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"pip-video\"]'); return Boolean(v && Number.isFinite(v.duration) && v.duration > 0.5); }",
                timeout=10000,
            )

            # Verify zero border width and full-bleed video fill (no letterbox bars or crop)
            pip_metrics = page.evaluate(
                """() => {
                  const win = document.querySelector('[data-testid="pip-window"]');
                  const vid = document.querySelector('[data-testid="pip-video"]');
                  if (!win || !vid) return null;
                  const cs = getComputedStyle(win);
                  const wr = win.getBoundingClientRect();
                  const vr = vid.getBoundingClientRect();
                  return {
                    borderTop: cs.borderTopWidth,
                    borderLeft: cs.borderLeftWidth,
                    diffW: Math.abs(wr.width - vr.width),
                    diffH: Math.abs(wr.height - vr.height),
                  };
                }"""
            )
            assert pip_metrics is not None
            assert pip_metrics["borderTop"] == "0px", f"Expected 0px PiP border, got {pip_metrics['borderTop']}"
            assert pip_metrics["borderLeft"] == "0px", f"Expected 0px PiP border, got {pip_metrics['borderLeft']}"
            assert pip_metrics["diffW"] <= 1.5 and pip_metrics["diffH"] <= 1.5, f"Video does not fill PiP cleanly: {pip_metrics}"

            # Subtitle overlay should work inside PiP for MKV track
            expect(page.get_by_test_id("pip-sub-overlay")).to_be_visible()

            # Advance time in PiP, mute it, and return to main viewer -> main viewer syncs back
            page.get_by_test_id("pip-mute-btn").click()
            page.evaluate(
                "() => { const v = document.querySelector('[data-testid=\"pip-video\"]'); if (v) v.currentTime = 0.65; }"
            )
            page.get_by_test_id("pip-restore-btn").click()
            expect(pip_win).to_be_hidden()
            expect(pip_btn).to_have_attribute("aria-pressed", "false")

            synced_time = page.evaluate(
                "() => document.querySelector('[data-testid=\"video-element\"]')?.currentTime ?? 0"
            )
            synced_muted = page.evaluate(
                "() => document.querySelector('[data-testid=\"video-element\"]')?.muted ?? false"
            )
            assert abs(synced_time - 0.65) < 0.25, f"Expected synced ~0.65s, got {synced_time}"
            assert synced_muted is True, "Expected mute state to sync back from PiP"

            # Verify standalone ?mode=pip entrypoint (rendered inside native Tauri 'pip' window)
            params = urllib.parse.urlencode(
                {
                    "mode": "pip",
                    "photoId": mkv_id,
                    "fileName": "MOVIE_03.mkv",
                    "currentTime": "0.35",
                    "rate": "1",
                    "playing": "false",
                    "muted": "false",
                    "loop": "false",
                    "subTrackId": "emb-0",
                }
            )
            pip_page = browser.new_page(viewport={"width": 432, "height": 243})
            pip_page.on("pageerror", lambda err: errors.append(str(err)))
            pip_page.goto(f"{BASE_URL}/?{params}", wait_until="networkidle")
            expect(pip_page.get_by_test_id("pip-window")).to_be_visible()
            expect(pip_page.get_by_text("MOVIE_03.mkv")).to_be_visible()
            pip_page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"pip-video\"]'); return Boolean(v && Number.isFinite(v.duration) && v.duration > 0.5); }",
                timeout=10000,
            )
            expect(pip_page.get_by_test_id("pip-sub-btn")).to_be_visible()

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except Exception:
            proc.kill()


if __name__ == "__main__":
    try:
        run_tests()
        print("ALL PIP WINDOW PLAYWRIGHT CHECKS PASSED")
    except Exception:
        traceback.print_exc()
        sys.exit(1)
