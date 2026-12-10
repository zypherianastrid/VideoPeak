"""Verification for VideoPlayer Light Mode contrast & complete Subtitle Customization Studio."""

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


def parse_rgb_luminance(rgb_str: str) -> float:
    nums = [int(x.strip()) for x in rgb_str.split("(")[1].split(")")[0].split(",")[:3]]
    r, g, b = nums
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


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
            # Ensure Light Mode is active (where dark-text-on-dark-card contrast bug occurred)
            theme_attr = page.evaluate("() => document.documentElement.getAttribute('data-theme')")
            assert theme_attr == "light", f"Expected light theme for contrast test, got {theme_attr}"

            page.get_by_test_id("media-filter-video").click()
            page.locator("[data-testid^='photo-tile-']").last.click()
            expect(page.get_by_test_id("video-player")).to_be_visible()
            page.wait_for_function(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); return Boolean(v && Number.isFinite(v.duration) && v.duration > 0.5); }",
                timeout=10000,
            )

            # 1. Visual & Audio contrast in Light Mode
            page.get_by_test_id("video-advanced-toggle").click()
            adv_panel = page.get_by_test_id("video-advanced-panel")
            expect(adv_panel).to_be_visible()

            label_colors = page.evaluate(
                """() => {
                  const allSpans = Array.from(document.querySelectorAll('[data-testid="video-advanced-panel"] span'));
                  return allSpans.map((el) => ({
                    text: el.textContent?.trim(),
                    color: getComputedStyle(el).color,
                  }));
                }"""
            )
            audio_label = next((x for x in label_colors if x["text"] == "Audio Boost"), None)
            pct_value = next((x for x in label_colors if x["text"] == "100%"), None)
            assert audio_label is not None and pct_value is not None, f"Missing labels: {label_colors}"
            assert parse_rgb_luminance(audio_label["color"]) > 200, f"Low label contrast: {audio_label}"
            assert parse_rgb_luminance(pct_value["color"]) > 150, f"Low value contrast: {pct_value}"

            # Close Visual & Audio panel
            page.get_by_test_id("video-advanced-toggle").click()

            # 2. Subtitle customization + timing delay + external load
            page.evaluate(
                "() => { const v = document.querySelector('[data-testid=\"video-element\"]'); if (v) v.currentTime = 0.3; }"
            )
            expect(page.get_by_test_id("video-subtitle-overlay")).to_be_visible()

            page.get_by_test_id("video-subtitle-btn").click()
            expect(page.get_by_test_id("video-subtitle-popover")).to_be_visible()

            # Test timing delay (+0.5s shifts cue out of 0.3s range since cue 1 starts at 0.05s)
            page.get_by_test_id("video-sub-delay-plus").click()
            expect(page.get_by_test_id("video-sub-delay-value")).to_contain_text("+0.5")
            expect(page.get_by_test_id("video-subtitle-overlay")).to_be_hidden()
            page.get_by_test_id("video-sub-delay-reset").click()
            expect(page.get_by_test_id("video-subtitle-overlay")).to_be_visible()

            # Test external subtitle load button
            page.get_by_test_id("video-subtitle-load-btn").click()
            expect(page.get_by_test_id("video-subtitle-overlay")).to_contain_text("Subtitel eksternal")

            # Switch to Customization tab & test styling + persistence
            page.get_by_test_id("sub-tab-style").click()
            expect(page.get_by_test_id("sub-style-preview")).to_be_visible()
            page.get_by_test_id("sub-preset-high-contrast").click()
            page.get_by_test_id("sub-font-serif").click()
            page.get_by_test_id("sub-edge-outline").click()
            page.get_by_test_id("sub-edge-outline").hover()
            outline_color = page.evaluate(
                "() => getComputedStyle(document.querySelector('[data-testid=\"sub-edge-outline\"]')).color"
            )
            assert parse_rgb_luminance(outline_color) < 50, f"Active hovered segment must stay dark text, got {outline_color}"
            page.get_by_test_id("sub-pos-top").click()
            page.get_by_test_id("sub-align-left").click()

            overlay_style = page.evaluate(
                """() => {
                  const el = document.querySelector('[data-testid="video-subtitle-overlay"]');
                  if (!el) return null;
                  const cs = getComputedStyle(el);
                  return {
                    fontFamily: cs.fontFamily,
                    color: cs.color,
                    fontWeight: cs.fontWeight,
                    textAlign: cs.textAlign,
                    top: el.style.top,
                  };
                }"""
            )
            assert overlay_style is not None
            assert "Georgia" in overlay_style["fontFamily"], f"Expected Serif font: {overlay_style}"
            assert overlay_style["fontWeight"] == "700", f"Expected bold weight: {overlay_style}"
            assert overlay_style["textAlign"] == "left", f"Expected left align: {overlay_style}"
            assert overlay_style["top"] != "", f"Expected top positioning: {overlay_style}"

            # Verify paired 2-column rows align horizontally within 1px
            row_alignment = page.evaluate(
                """() => {
                  const pairs = [
                    ['sub-fontsize-slider', 'sub-lineheight-slider'],
                    ['sub-radius-slider', 'sub-offset-slider'],
                    ['sub-font-sans', 'sub-edge-none'],
                    ['sub-weight-400', 'sub-pos-top'],
                    ['sub-text-opacity-slider', 'sub-bg-opacity-slider'],
                  ];
                  return pairs.map(([a, b]) => {
                    const ra = document.querySelector(`[data-testid="${a}"]`)?.getBoundingClientRect();
                    const rb = document.querySelector(`[data-testid="${b}"]`)?.getBoundingClientRect();
                    return { a, b, diffY: ra && rb ? Math.abs(ra.top - rb.top) : 999 };
                  });
                }"""
            )
            for pair in row_alignment:
                assert pair["diffY"] <= 1.5, f"Row pair misaligned: {pair}"

            # Reset restores defaults
            page.get_by_test_id("sub-style-reset-btn").click()
            reset_top = page.evaluate(
                "() => document.querySelector('[data-testid=\"video-subtitle-overlay\"]')?.style.top ?? ''"
            )
            assert reset_top == "", f"Expected bottom positioning after reset, got top={reset_top}"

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
        print("ALL CONTRAST & SUBTITLE STUDIO PLAYWRIGHT CHECKS PASSED")
    except Exception:
        traceback.print_exc()
        sys.exit(1)
