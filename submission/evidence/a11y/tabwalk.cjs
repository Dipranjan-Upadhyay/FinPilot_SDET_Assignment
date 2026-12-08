// Keyboard walk: press Tab N times on a page and record each focused element and whether it shows a
// visible focus indicator (outline or box-shadow differs from the unfocused state).
// Usage: node tabwalk.cjs <qa_dir> <web_url> <out_file>
const path = require('path');
const fs = require('fs');
const [qaDir, web, out] = process.argv.slice(2);
const { chromium } = require(path.join(qaDir, 'node_modules', '@playwright', 'test'));

(async () => {
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const lines = [`# Keyboard / focus walk - ${new Date().toISOString()} - ${web} - Chromium 1280x800`, ''];
  await page.goto(`${web}/login`);
  await page.getByLabel(/email/i).fill('viewer@finpilot.test');
  await page.getByLabel(/password/i).fill('Viewer#2026');
  await page.keyboard.press('Enter');
  await page.waitForURL(/\/customers/);

  async function walk(url, stops, action) {
    await page.goto(`${web}${url}`);
    await page.waitForLoadState('networkidle');
    if (action) await action();
    await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
    lines.push(`## ${url}${action ? ' (after opening dialog)' : ''}`, '', '| # | element | accessible text | visible focus indicator |', '|---|---|---|---|');
    let none = 0;
    for (let i = 1; i <= stops; i++) {
      await page.keyboard.press('Tab');
      const info = await page.evaluate(() => {
        const el = document.activeElement;
        if (!el || el === document.body) return null;
        const cs = getComputedStyle(el);
        const ring = (cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== 'none');
        const name = (el.getAttribute('aria-label') || el.innerText || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().replace(/\s+/g, ' ').slice(0, 50);
        return { tag: el.tagName.toLowerCase() + (el.getAttribute('role') ? `[role=${el.getAttribute('role')}]` : ''), name, ring };
      });
      if (!info) { lines.push(`| ${i} | (body) | | |`); continue; }
      if (!info.ring) none++;
      lines.push(`| ${i} | ${info.tag} | ${info.name.replace(/\|/g, '/')} | ${info.ring ? 'yes' : '**no**'} |`);
    }
    lines.push('', `Stops without a visible indicator: ${none}/${stops}`, '');
  }

  await walk('/customers', 20);
  await walk('/customers/C0002/goals', 12);
  await walk('/customers/C0002/goals', 8, async () => {
    await page.getByRole('button', { name: /new goal/i }).click();
    await page.getByRole('dialog').waitFor();
  });
  // Escape closes the dialog?
  await page.keyboard.press('Escape');
  const open = await page.getByRole('dialog').isVisible().catch(() => false);
  lines.push(`Escape closes the goal dialog: ${open ? '**no**' : 'yes'}`, '');
  fs.writeFileSync(out, lines.join('\n'));
  await browser.close();
})().catch((e) => { console.error(e); process.exit(1); });
