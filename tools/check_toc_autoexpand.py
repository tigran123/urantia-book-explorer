from playwright.sync_api import sync_playwright
import json

out = {}

with sync_playwright() as p:
    browser = p.chromium.launch(headless=True)
    page = browser.new_page(viewport={"width": 1600, "height": 900})
    page.goto("http://localhost:8088/", wait_until="networkidle", timeout=120000)
    page.wait_for_selector("#toc_autoexpand", state="attached", timeout=120000)

    out["has_checkbox"] = page.locator("#toc_autoexpand").count() == 1
    out["default_checked"] = page.is_checked("#toc_autoexpand")

    state = page.evaluate(
        """
        () => {
          const $toc = $('#col1toc .toc').first();
          const $target = $toc.find('a.U1_1_0').first();
          if ($target.length === 0) return { ok: false, reason: 'target_not_found' };

          $toc.bonsai('expandTo', $target.closest('li'));
          const before = $toc.find('li.expanded').length;

          $('#col3rad').click();
          $('#col1rad').click();

          const after = $toc.find('li.expanded').length;
          return { ok: true, before, after };
        }
        """
    )
    out["toc_state_switch"] = state

    browser.close()

print(json.dumps(out, ensure_ascii=False))
