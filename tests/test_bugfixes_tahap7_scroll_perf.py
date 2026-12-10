"""Verification for Tahap 7: Startup & first-scroll performance with memoized GridTile."""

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

            page.goto(f"{BASE_URL}/?mockCount=3500", wait_until="networkidle")
            expect(page.get_by_test_id("gallery-view")).to_have_attribute("data-loaded-count", "100")

            # Verify tile elements preserve identity across incremental scroll (zero unnecessary DOM unmount)
            first_tile_el = page.evaluate_handle(
                "() => document.querySelector('[data-testid=\"photo-tile-1\"]')"
            )
            t0 = time.perf_counter()
            for y in range(40, 200, 40):
                page.evaluate(
                    "(scrollY) => { const g = document.querySelector('[data-testid=\"virtual-photo-grid\"]'); if (g) g.scrollTop = scrollY; }",
                    y,
                )
                page.wait_for_timeout(16)
            elapsed_ms = (time.perf_counter() - t0) * 1000.0

            same_dom_node = page.evaluate(
                "(el) => el === document.querySelector('[data-testid=\"photo-tile-1\"]')",
                first_tile_el,
            )
            assert same_dom_node, "Tile DOM node must stay stable across incremental scroll"
            assert elapsed_ms < 1500, f"Incremental scroll took too long: {elapsed_ms:.1f}ms"

            # Verify memoized GridTile marker and bounded DOM after deep scroll
            expect(page.locator("[data-grid-tile-memo='true']").first).to_be_visible()
            page.evaluate(
                "() => { const g = document.querySelector('[data-testid=\"virtual-photo-grid\"]'); if (g) g.scrollTop = 2600; }"
            )
            page.wait_for_timeout(100)
            assert page.locator("[data-testid^='photo-tile-']").count() <= 75

            assert not errors, f"Uncaught page errors: {errors}"
            browser.close()
    finally:
        proc.terminate()
        try:
            proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            proc.kill()

    print("ALL TAHAP 7 SCROLL PERF PLAYWRIGHT CHECKS PASSED")


if __name__ == "__main__":
    try:
        run_tests()
    except Exception:
        traceback.print_exc()
        sys.exit(1)
