import { execSync } from 'node:child_process';

function detectChromiumExecutable(): string | null {
  const candidates = ['chromium', 'chromium-browser', 'google-chrome', 'google-chrome-stable'];
  for (const bin of candidates) {
    try {
      const resolved = execSync(`command -v ${bin}`, { stdio: ['ignore', 'pipe', 'ignore'] })
        .toString()
        .trim();
      if (resolved) return resolved;
    } catch {
      // candidate not found
    }
  }
  return null;
}

async function run() {
  const chromiumPath = detectChromiumExecutable();
  if (!chromiumPath) {
    console.log(
      'Skipped: Chromium binary not installed in this environment (browser E2E smoke test requires Playwright + Chromium).'
    );
    process.exit(0);
  }

  interface PlaywrightModuleLike {
    chromium?: { launch: (opts: { executablePath?: string }) => Promise<unknown> };
  }

  let playwrightMod: PlaywrightModuleLike | null = null;
  try {
    // Dynamic import so package.json does not require heavyweight Playwright when absent
    const pkgName = 'playwright';
    playwrightMod = (await import(pkgName)) as PlaywrightModuleLike;
  } catch {
    console.log(
      `Skipped: Chromium detected at ${chromiumPath}, but the "playwright" npm package is not installed.`
    );
    process.exit(0);
  }

  const chromiumLauncher = playwrightMod?.chromium;
  if (!chromiumLauncher) {
    console.log('Skipped: Playwright chromium launcher unavailable.');
    process.exit(0);
  }

  const baseUrl = process.env.SMOKE_BASE_URL || 'http://127.0.0.1:3000';
  const browser = (await chromiumLauncher.launch({ executablePath: chromiumPath })) as {
    newPage: () => Promise<{
      goto: (url: string, opts?: { waitUntil?: string }) => Promise<void>;
      on: (event: string, cb: (arg: { text: () => string }) => void) => void;
      locator: (sel: string) => { count: () => Promise<number>; first: () => { click: () => Promise<void> } };
    }>;
    close: () => Promise<void>;
  };

  try {
    const page = await browser.newPage();
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.text().toLowerCase().includes('error')) {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto(baseUrl, { waitUntil: 'networkidle' });
    await page.goto(`${baseUrl}/volunteer`, { waitUntil: 'networkidle' });

    if (consoleErrors.length > 0) {
      throw new Error(`Console errors detected during Playwright smoke test:\n${consoleErrors.join('\n')}`);
    }
    console.log(`Playwright smoke test passed against ${baseUrl}`);
  } finally {
    await browser.close();
  }
}

void run();
