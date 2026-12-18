import fs from 'node:fs';
import path from 'node:path';
import { chromium } from 'playwright';

const html = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px;
    height: 630px;
    overflow: hidden;
    font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
    background: radial-gradient(circle at 22% 45%, #4a1523 0%, #1a1523 55%, #0f172a 100%);
    color: #fff;
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 56px 68px;
  }
  .accent-bar {
    position: absolute;
    top: 0;
    left: 0;
    right: 0;
    height: 8px;
    background: linear-gradient(90deg, #c92a42, #ffd700, #c92a42);
    z-index: 2;
  }
  .left-col {
    position: relative;
    z-index: 2;
    max-width: 650px;
    display: flex;
    flex-direction: column;
    gap: 18px;
  }
  .top-pill {
    display: inline-block;
    align-self: flex-start;
    padding: 8px 18px;
    border-radius: 999px;
    background: rgba(201, 42, 66, 0.25);
    border: 1px solid rgba(255, 215, 0, 0.45);
    color: #ffd700;
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.14em;
    text-transform: uppercase;
  }
  .main-title {
    font-size: 56px;
    line-height: 1.1;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: #ffffff;
    text-shadow: 0 4px 20px rgba(0, 0, 0, 0.6);
  }
  .main-title span {
    color: #ffd700;
  }
  .tagline {
    font-size: 24px;
    line-height: 1.4;
    color: #e2e8f0;
    font-weight: 500;
  }
  .features {
    display: flex;
    gap: 14px;
    margin-top: 10px;
  }
  .feat-chip {
    background: rgba(255, 255, 255, 0.08);
    border: 1px solid rgba(255, 255, 255, 0.18);
    padding: 8px 16px;
    border-radius: 10px;
    font-size: 16px;
    font-weight: 600;
    color: #f8fafc;
  }
  .right-col {
    position: relative;
    z-index: 2;
    display: flex;
    align-items: center;
    justify-content: center;
    padding-right: 12px;
  }
  .book-mockup {
    width: 340px;
    height: 465px;
    border-radius: 6px 16px 16px 6px;
    background: linear-gradient(145deg, #7c1c2e 0%, #561120 100%);
    box-shadow:
      -12px 18px 40px rgba(0, 0, 0, 0.75),
      inset 14px 0 24px rgba(0, 0, 0, 0.55),
      0 0 0 1px rgba(255, 215, 0, 0.3);
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 36px;
    text-align: center;
    transform: rotate(-2.5deg);
  }
  .book-inner-frame {
    position: absolute;
    inset: 18px;
    left: 26px;
    border: 2px solid rgba(255, 215, 0, 0.45);
    border-radius: 6px;
    pointer-events: none;
  }
  .book-vol {
    background: rgba(0, 0, 0, 0.45);
    border: 1px solid rgba(255, 215, 0, 0.6);
    color: #ffd700;
    padding: 5px 14px;
    border-radius: 999px;
    font-size: 13px;
    font-weight: 700;
    letter-spacing: 0.12em;
    text-transform: uppercase;
    margin-bottom: 18px;
  }
  .book-title {
    font-family: Georgia, 'Times New Roman', serif;
    font-size: 32px;
    line-height: 1.25;
    font-weight: 700;
    color: #ffd700;
    text-shadow: 0 3px 10px rgba(0, 0, 0, 0.85);
    margin-bottom: 20px;
  }
  .book-sub {
    font-size: 14px;
    color: rgba(255, 236, 179, 0.9);
    font-weight: 600;
    letter-spacing: 0.06em;
    text-transform: uppercase;
  }
</style>
</head>
<body>
  <div class="accent-bar"></div>
  <div class="left-col">
    <div class="top-pill">DECEMBER 2018 &bull; 8 YEARS WITH OUR OSHI</div>
    <h1 class="main-title">Off the Gourd;<br><span>My Mio Travel Book</span></h1>
    <p class="tagline">Ookami Mio 8th Anniversary Commemorative Fan Archive &amp; Global Travel Collection</p>
    <div class="features">
      <div class="feat-chip">3D Interactive Book</div>
      <div class="feat-chip">Global Fan Memories</div>
      <div class="feat-chip">Open for Submissions</div>
    </div>
  </div>
  <div class="right-col">
    <div class="book-mockup">
      <div class="book-inner-frame"></div>
      <div class="book-vol">Volume 1</div>
      <div class="book-title">Off the gourd;<br>My Mio<br>Travel Book</div>
      <div class="book-sub">Miofa Fan Community</div>
    </div>
  </div>
</body>
</html>`;

const tmpHtml = path.resolve('.svelte-kit', 'og-banner.tmp.html');
fs.mkdirSync(path.dirname(tmpHtml), { recursive: true });
fs.writeFileSync(tmpHtml, html);

const browser = await chromium.launch({
	executablePath: 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe'
});
const page = await browser.newPage({ viewport: { width: 1200, height: 630 } });
await page.goto(`file:///${tmpHtml.replace(/\\/g, '/')}`);
await page.screenshot({ path: 'static/og-banner.png' });
await browser.close();
fs.unlinkSync(tmpHtml);
console.log('Generated static/og-banner.png (1200x630)');
