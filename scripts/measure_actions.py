"""Measure SLAM load breakdown and interactive action timings (phone & desktop).

Usage:
  uv run -q --python 3.13 --with playwright python scripts/measure_actions.py --base-url https://slam.beta.nyc [--phone] [--runs 3]

Measures:
  1. Load breakdown (usable time, FCP/LCP, JS/data/basemap bytes, long tasks) on worst pages.
  2. Core user actions (from click/input until new numbers & frame are painted on screen):
     - Front page: pick a district (mn-cd5)
     - District list (/mn-cd5/): switch to Health grades tab (3,143 rows), then filter
     - Busiest 311 map (/bk-cd1/map/): change 311 date range, enable all layers + rings, switch to 3D + whole tower
     - Busiest liquor map (/mn-cd5/map/): load usable time, enable all layers + rings
     - Largest address page (/address/?id=1082908): time until real address renders
"""

from __future__ import annotations

import argparse
import asyncio
import json
import statistics as st
import time
from urllib.parse import urlparse

from playwright.async_api import async_playwright

OBS = """window.__m = { lcp: 0, tbt: 0, longTasks: [] };
new PerformanceObserver(l => {
  for (const e of l.getEntries()) window.__m.lcp = e.startTime;
}).observe({ type: 'largest-contentful-paint', buffered: true });
new PerformanceObserver(l => {
  for (const e of l.getEntries()) {
    window.__m.tbt += Math.max(0, e.duration - 50);
    window.__m.longTasks.push({ start: Math.round(e.startTime), dur: Math.round(e.duration) });
  }
}).observe({ type: 'longtask', buffered: true });"""


async def next_paint(page) -> None:
    await page.evaluate("() => new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))")


async def configure_device(context, page, phone: bool):
    cdp = await context.new_cdp_session(page)
    if phone:
        await cdp.send("Emulation.setCPUThrottlingRate", {"rate": 4})
        await cdp.send(
            "Network.emulateNetworkConditions",
            {
                "offline": False,
                "latency": 150,
                "downloadThroughput": int(1.6e6 / 8),
                "uploadThroughput": int(750e3 / 8),
            },
        )
    return cdp


def classify_resource(url: str, base_host: str) -> str:
    u = urlparse(url)
    host = u.hostname or ""
    path = u.path
    if host != base_host:
        if path.endswith("nyc.pmtiles") or "/fonts/Noto" in path or "openfreemap" in host:
            return "basemap"
        return "third_party"
    if path.endswith((".js", ".mjs")):
        return "js"
    if path.endswith(".css"):
        return "css"
    if "/data/" in path or path.endswith((".json", ".geojson")):
        return "data"
    return "html_other"


async def load_breakdown(browser, base_url: str, path: str, wait_fn, phone: bool, runs: int):
    base_host = urlparse(base_url).hostname or ""
    results = []
    for _ in range(runs):
        context = await browser.new_context(
            viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900},
            is_mobile=phone,
            has_touch=phone,
            device_scale_factor=2,
            reduced_motion="reduce",
        )
        await context.add_init_script(OBS)
        page = await context.new_page()
        cdp = await configure_device(context, page, phone)
        wire_by_cat: dict[str, int] = {}
        encoded_by_req: dict[str, str] = {}

        def on_req(params):
            encoded_by_req[params["requestId"]] = classify_resource(params["request"]["url"], base_host)

        def on_fin(params):
            cat = encoded_by_req.get(params["requestId"], "other")
            wire_by_cat[cat] = wire_by_cat.get(cat, 0) + int(params.get("encodedDataLength", 0))

        cdp.on("Network.requestWillBeSent", on_req)
        cdp.on("Network.loadingFinished", on_fin)
        await cdp.send("Network.enable")

        t0 = time.monotonic()
        await page.goto(base_url.rstrip("/") + path, wait_until="commit", timeout=90_000)
        await wait_fn(page)
        await next_paint(page)
        usable_s = time.monotonic() - t0
        perf = await page.evaluate(
            r"""() => {
              const nav = performance.getEntriesByType('navigation')[0];
              const fcp = performance.getEntriesByName('first-contentful-paint')[0]?.startTime || 0;
              const res = performance.getEntriesByType('resource').map(r => ({
                name: r.name.replace(/^https?:\/\/[^/]+/, ''),
                start_ms: Math.round(r.startTime),
                dur_ms: Math.round(r.duration),
                enc_kb: Math.round((r.encodedBodySize || 0) / 100) / 10,
                dec_kb: Math.round((r.decodedBodySize || 0) / 100) / 10
              }));
              const top_res = [...res].sort((a, b) => b.dur_ms - a.dur_ms).slice(0, 8);
              return {
                fcp_s: fcp / 1e3,
                lcp_s: window.__m.lcp / 1e3,
                tbt_s: window.__m.tbt / 1e3,
                dom_interactive_s: (nav?.domInteractive || 0) / 1e3,
                dom_complete_s: (nav?.domComplete || 0) / 1e3,
                html_dec_kb: (nav?.decodedBodySize || 0) / 1e3,
                res_count: res.length,
                top_res,
              };
            }"""
        )
        results.append(
            {
                "usable_s": round(usable_s, 3),
                "fcp_s": round(perf["fcp_s"], 3),
                "lcp_s": round(perf["lcp_s"], 3),
                "tbt_s": round(perf["tbt_s"], 3),
                "dom_interactive_s": round(perf["dom_interactive_s"], 3),
                "html_dec_kb": round(perf["html_dec_kb"], 1),
                "wire_kb": {k: round(v / 1e3, 1) for k, v in sorted(wire_by_cat.items())},
                "wire_total_kb": round(sum(wire_by_cat.values()) / 1e3, 1),
                "top_res": perf["top_res"],
            }
        )
        await context.close()
    med = {
        k: round(st.median(r[k] for r in results), 3)
        for k in ("usable_s", "fcp_s", "lcp_s", "tbt_s", "dom_interactive_s", "html_dec_kb", "wire_total_kb")
    }
    med["wire_kb"] = results[-1]["wire_kb"]
    med["top_res"] = results[-1]["top_res"]
    return med


async def wait_map_ready(page):
    await page.wait_for_function(
        "() => { const s = document.querySelector('.status'); return s && /^Map loaded/.test(s.textContent || ''); }",
        timeout=90_000,
    )


async def wait_list_ready(page):
    await page.wait_for_selector("table tbody tr", timeout=60_000)
    await page.wait_for_load_state("load", timeout=60_000)


async def wait_address_ready(page):
    await page.wait_for_function(
        "() => { const h = document.querySelector('main h1'); return h && h.textContent && h.textContent.trim() !== 'Address'; }",
        timeout=60_000,
    )


async def time_actions(browser, base_url: str, phone: bool, runs: int):
    timings: dict[str, list[float]] = {
        "home_pick_district_ms": [],
        "list_mn_cd5_health_tab_ms": [],
        "list_mn_cd5_filter_ms": [],
        "map_bk_cd1_date_change_ms": [],
        "map_bk_cd1_all_layers_ms": [],
        "map_bk_cd1_3d_ms": [],
        "map_bk_cd1_whole_tower_ms": [],
        "map_mn_cd5_all_layers_ms": [],
    }

    for _ in range(runs):
        # 1. Home page: pick district mn-cd5
        ctx = await browser.new_context(
            viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900},
            is_mobile=phone,
            has_touch=phone,
            device_scale_factor=2,
            reduced_motion="reduce",
        )
        pg = await ctx.new_page()
        await configure_device(ctx, pg, phone)
        await pg.goto(base_url.rstrip("/") + "/", wait_until="commit", timeout=90_000)
        await wait_map_ready(pg)
        t0 = time.monotonic()
        await pg.locator("#area").select_option("mn-cd5")
        await pg.locator(".card h2").wait_for(state="visible", timeout=15_000)
        await next_paint(pg)
        timings["home_pick_district_ms"].append((time.monotonic() - t0) * 1000)
        await ctx.close()

        # 2. Worst district list (/mn-cd5/): switch to Health grades tab (3,143 rows), then filter
        ctx = await browser.new_context(
            viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900},
            is_mobile=phone,
            has_touch=phone,
            device_scale_factor=2,
            reduced_motion="reduce",
        )
        pg = await ctx.new_page()
        await configure_device(ctx, pg, phone)
        await pg.goto(base_url.rstrip("/") + "/mn-cd5/", wait_until="commit", timeout=90_000)
        await wait_list_ready(pg)
        await pg.wait_for_timeout(1500)  # until the page's code runs, a tap on a tab does nothing
        t0 = time.monotonic()
        await pg.locator("#tab-health").click()
        await pg.wait_for_function(
            # The liquor tab has over 1,000 rows too, so wait for this tab's own words.
            "() => /health grade/.test(document.querySelector('#panel caption')?.textContent ?? '')", timeout=30_000
        )
        await next_paint(pg)
        timings["list_mn_cd5_health_tab_ms"].append((time.monotonic() - t0) * 1000)

        t0 = time.monotonic()
        await pg.locator('input[type="search"]').fill("pizza")
        await pg.wait_for_function(
            "() => document.querySelectorAll('#panel tbody tr').length < 500", timeout=30_000
        )
        await next_paint(pg)
        timings["list_mn_cd5_filter_ms"].append((time.monotonic() - t0) * 1000)
        await ctx.close()

        # 3. Busiest 311 map (/bk-cd1/map/): dates, all layers, 3D, whole tower
        ctx = await browser.new_context(
            viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900},
            is_mobile=phone,
            has_touch=phone,
            device_scale_factor=2,
            reduced_motion="reduce",
        )
        pg = await ctx.new_page()
        await configure_device(ctx, pg, phone)
        await pg.goto(base_url.rstrip("/") + "/bk-cd1/map/", wait_until="commit", timeout=90_000)
        await wait_map_ready(pg)
        if phone:
            await pg.get_by_role("button", name="Map options").click()
            await pg.locator("#from").wait_for(state="visible", timeout=15_000)
        before_n = await pg.locator(".strip b").first.inner_text()
        t0 = time.monotonic()
        await pg.locator("#from").select_option(label="Jan 2025")
        await pg.wait_for_function(
            "(prev) => { const b = document.querySelector('.strip b'); return b && b.textContent !== prev; }",
            arg=before_n,
            timeout=30_000,
        )
        await next_paint(pg)
        timings["map_bk_cd1_date_change_ms"].append((time.monotonic() - t0) * 1000)

        # Reset date to full range before turning on all layers & 3D
        await pg.locator("#from").select_option(index=0)
        await next_paint(pg)

        # Turn on every unchecked layer (inactive liquor, cannabis, dining, schools, worship, rings)
        boxes = await pg.locator('aside input[type="checkbox"]').all()
        t0 = time.monotonic()
        for b in boxes:
            if not await b.is_checked():
                await b.check()
        await next_paint(pg)
        timings["map_bk_cd1_all_layers_ms"].append((time.monotonic() - t0) * 1000)

        if phone:
            await pg.get_by_role("button", name="Close map options").click()
            await next_paint(pg)

        # Switch to 3D (18,963 complaints into instanced WebGL2 columns)
        t0 = time.monotonic()
        await pg.get_by_role("button", name="3D").click()
        await pg.wait_for_selector("#tower", state="visible", timeout=30_000)
        await next_paint(pg)
        timings["map_bk_cd1_3d_ms"].append((time.monotonic() - t0) * 1000)

        # Click "See whole tower"
        t0 = time.monotonic()
        await pg.locator("#tower").click()
        await pg.wait_for_function(
            "() => document.querySelector('#tower')?.textContent?.includes('Back to big disks')",
            timeout=30_000,
        )
        await next_paint(pg)
        timings["map_bk_cd1_whole_tower_ms"].append((time.monotonic() - t0) * 1000)
        await ctx.close()

        # 4. Busiest liquor map (/mn-cd5/map/): turn on every layer
        ctx = await browser.new_context(
            viewport={"width": 390, "height": 844} if phone else {"width": 1440, "height": 900},
            is_mobile=phone,
            has_touch=phone,
            device_scale_factor=2,
            reduced_motion="reduce",
        )
        pg = await ctx.new_page()
        await configure_device(ctx, pg, phone)
        await pg.goto(base_url.rstrip("/") + "/mn-cd5/map/", wait_until="commit", timeout=90_000)
        await wait_map_ready(pg)
        if phone:
            await pg.get_by_role("button", name="Map options").click()
            await pg.locator("aside input[type=checkbox]").first.wait_for(state="visible", timeout=15_000)
        boxes = await pg.locator('aside input[type="checkbox"]').all()
        t0 = time.monotonic()
        for b in boxes:
            if not await b.is_checked():
                await b.check()
        await next_paint(pg)
        timings["map_mn_cd5_all_layers_ms"].append((time.monotonic() - t0) * 1000)
        await ctx.close()

    return {k: round(st.median(v), 1) for k, v in timings.items()}


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--base-url", default="https://slam.beta.nyc")
    ap.add_argument("--phone", action="store_true")
    ap.add_argument("--runs", type=int, default=3)
    ap.add_argument("--only-pages", nargs="*", help="Subset of load breakdown keys")
    ap.add_argument("--skip-actions", action="store_true")
    args = ap.parse_args()

    pages = [
        ("home", "/", wait_map_ready),
        ("list_mn_cd5", "/mn-cd5/", wait_list_ready),
        ("map_bk_cd1", "/bk-cd1/map/", wait_map_ready),
        ("map_mn_cd5", "/mn-cd5/map/", wait_map_ready),
        ("address_largest", "/address/?id=1082908", wait_address_ready),
    ]
    if args.only_pages:
        pages = [p for p in pages if p[0] in args.only_pages]

    async with async_playwright() as p:
        browser = await p.chromium.launch(channel="chromium", args=["--use-angle=metal", "--disable-quic"])
        loads = {}
        for name, path, wait_fn in pages:
            loads[name] = await load_breakdown(browser, args.base_url, path, wait_fn, args.phone, args.runs)
        actions = None if args.skip_actions else await time_actions(browser, args.base_url, args.phone, args.runs)
        await browser.close()

    print(
        json.dumps(
            {
                "base_url": args.base_url,
                "device": "phone" if args.phone else "desktop",
                "runs": args.runs,
                "loads": loads,
                "actions": actions,
            },
            indent=2,
        )
    )


if __name__ == "__main__":
    asyncio.run(main())
