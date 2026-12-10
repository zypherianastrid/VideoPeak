"""TDD RED->GREEN verification for Tahap 8: Windows File Associations & Default Apps UI."""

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
            page.get_by_test_id("settings-tab-general").click()

            assoc = page.get_by_test_id("settings-file-associations")
            expect(assoc).to_be_visible()
            assoc_text = assoc.inner_text()
            assert "33" in assoc_text, f"Expected all 33 supported formats listed: {assoc_text}"
            assert "MKV" in assoc_text and "MP4" in assoc_text and "SVG" in assoc_text, (
                f"Expected video and image extensions in associations summary: {assoc_text}"
            )

            reg_btn = page.get_by_test_id("settings-register-assoc-btn")
            expect(reg_btn).to_be_visible()
            reg_btn.click()
            expect(page.get_by_text("33 format terdaftar")).to_be_visible()

            default_btn = page.get_by_test_id("settings-set-default-apps-btn")
            expect(default_btn).to_be_visible()

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 8 FILE ASSOC PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
