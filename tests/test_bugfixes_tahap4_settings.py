"""TDD RED->GREEN verification for Tahap 4: Settings Appearance tab has no duplicated Pustaka section."""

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
            page.get_by_test_id("nav-item-settings").click()
            expect(page.get_by_test_id("settings-view")).to_be_visible()

            # 1. Appearance tab must NOT duplicate Pustaka / Bersihkan cache
            page.get_by_test_id("settings-tab-appearance").click()
            content_text = page.get_by_test_id("settings-view").inner_text()
            assert "Bersihkan cache" not in content_text, (
                f"Appearance tab duplicates Pustaka cache controls: {content_text}"
            )
            assert "412 MB" not in content_text, (
                f"Settings must not show dummy '412 MB': {content_text}"
            )

            # 2. Library tab DOES own Pustaka & Bersihkan cache, with clean cacheLabel
            page.get_by_test_id("settings-tab-library").click()
            expect(page.get_by_test_id("settings-clear-cache-btn")).to_be_visible()
            cache_text = page.get_by_test_id("settings-cache-size").inner_text()
            assert "412 MB" not in cache_text, (
                f"Library cache label must not show dummy '412 MB', got '{cache_text}'"
            )

            page.get_by_test_id("settings-clear-cache-btn").click()
            expect(page.get_by_test_id("settings-cache-size")).to_contain_text("0.0 MB (0)")

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 4 SETTINGS PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
