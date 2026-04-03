from playwright.sync_api import sync_playwright
import statistics
import json

URL = "http://localhost:8088/"


def summarize(values):
    if not values:
        return {"min": 0, "p50": 0, "p95": 0, "max": 0, "mean": 0}
    arr = sorted(values)
    p50 = arr[int(0.50 * (len(arr) - 1))]
    p95 = arr[int(0.95 * (len(arr) - 1))]
    return {
        "min": round(arr[0], 2),
        "p50": round(p50, 2),
        "p95": round(p95, 2),
        "max": round(arr[-1], 2),
        "mean": round(statistics.mean(arr), 2),
    }


def run_case(page, disable_notes):
    page.goto(URL, wait_until="networkidle", timeout=120000)
    page.wait_for_selector("#col1rad", timeout=120000)

    page.evaluate(
        """
        (disableNotes) => {
          window.__bench = { sync: [], rafGap: [], rafGap50: [], hlt: [] };
          if (disableNotes && typeof window.load_notes === 'function') {
            window.load_notes = function() {};
          }
          if (typeof window._highlight_toc_item_sync === 'function') {
            const oldSync = window._highlight_toc_item_sync;
            window._highlight_toc_item_sync = function() {
              const t0 = performance.now();
              const ret = oldSync.apply(this, arguments);
              window.__bench.hlt.push(performance.now() - t0);
              return ret;
            };
          }
        }
        """,
        disable_notes,
    )

    warmup = ["#col1rad", "#col3rad", "#col1rad", "#col3rad"]
    for sel in warmup:
        page.click(sel)
        page.wait_for_timeout(300)

    sequence = ["#col1rad", "#col3rad"] * 10
    for sel in sequence:
        result = page.evaluate(
            """
            async (selector) => {
              const btn = document.querySelector(selector);
              const t0 = performance.now();
              btn.click();
              const syncCost = performance.now() - t0;

              let last = performance.now();
              let maxGap = 0;
              let gaps50 = 0;
              let frames = 0;

              await new Promise((resolve) => {
                function step(now) {
                  const gap = now - last;
                  if (gap > maxGap) maxGap = gap;
                  if (gap > 50) gaps50 += 1;
                  last = now;
                  frames += 1;
                  if (frames >= 180) resolve();
                  else requestAnimationFrame(step);
                }
                requestAnimationFrame(step);
              });

              return { syncCost, maxGap, gaps50 };
            }
            """,
            sel,
        )
        page.evaluate(
            """
            (m) => {
              window.__bench.sync.push(m.syncCost);
              window.__bench.rafGap.push(m.maxGap);
              window.__bench.rafGap50.push(m.gaps50);
            }
            """,
            result,
        )

    metrics = page.evaluate("window.__bench")
    return {
        "runs": len(metrics["sync"]),
        "sync_ms": summarize(metrics["sync"]),
        "highlight_sync_ms": summarize(metrics["hlt"]),
        "max_raf_gap_ms": summarize(metrics["rafGap"]),
        "frames_over_50ms": summarize(metrics["rafGap50"]),
    }


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True)
        page = browser.new_page(viewport={"width": 1600, "height": 900})
        normal = run_case(page, disable_notes=False)
        no_notes = run_case(page, disable_notes=True)
        browser.close()

    report = {
        "normal": normal,
        "notes_disabled": no_notes,
    }

    print(json.dumps(report, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
