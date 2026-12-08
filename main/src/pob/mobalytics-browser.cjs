'use strict';

const { app, BrowserWindow } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');
const { MAX_EXPORT_BYTES, parsePlannerExport } = require('./mobalytics-export.cjs');
const { guideReference } = require('./mobalytics-guide.cjs');

const EXPORT_BUTTON = `(() => {
  const nodes = [...document.querySelectorAll('button, a, [role="button"]')];
  const button = nodes.find(node => /^download build file$/i.test(node.textContent.trim()) &&
    node.getClientRects().length && !node.disabled && node.getAttribute('aria-disabled') !== 'true');
  if (!button) return false;
  button.click();
  return true;
})()`;

async function readGuideInBrowser(input, parent, title) {
  const reference = guideReference(input);
  const folder = await fs.mkdtemp(path.join(app.getPath('temp'), 'gde-guide-'));
  let window;
  try {
    window = new BrowserWindow({
      title, parent: parent ?? undefined, width: 1040, height: 760,
      webPreferences: {
        sandbox: true, contextIsolation: true, nodeIntegration: false,
        partition: 'gde-mobalytics-import',
      },
    });
    const web = window.webContents;
    web.setWindowOpenHandler(() => ({ action: 'deny' }));
    const originalPath = new URL(reference.url).pathname.replace(/\/$/, '');
    const allowedPage = (url) => {
      try { return new URL(guideReference(url).url).pathname.replace(/\/$/, '') === originalPath; }
      catch { return false; }
    };
    for (const eventName of ['will-navigate', 'will-redirect']) {
      web.on(eventName, (event, legacyUrl) => {
        if (event.isMainFrame !== false && !allowedPage(event.url ?? legacyUrl)) event.preventDefault();
      });
    }

    return await new Promise((resolve, reject) => {
      const session = web.session;
      let downloadStarted = false;
      let activeDownload;
      let trying = false;
      let settled = false;
      let interval;
      let timer;
      const heading = () => web.getTitle().replace(/\s*[|–—-]\s*PoE 2\b.*$/i, '').trim().slice(0, 140);
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearInterval(interval);
        clearTimeout(timer);
        session.removeListener('will-download', onDownload);
        if (error) {
          activeDownload?.cancel();
          reject(error);
        } else {
          resolve(value);
        }
      };
      const onDownload = (event, item, origin) => {
        if (origin !== web) return;
        const bytes = item.getTotalBytes();
        if (downloadStarted || bytes > MAX_EXPORT_BYTES || !/\.(build|zip)$/i.test(item.getFilename())) {
          event.preventDefault();
          return;
        }
        downloadStarted = true;
        activeDownload = item;
        const target = path.join(folder, 'export');
        item.setSavePath(target);
        item.on('updated', () => {
          if (item.getReceivedBytes() > MAX_EXPORT_BYTES) item.cancel();
        });
        item.once('done', async (_event, state) => {
          try {
            if (state !== 'completed') throw new Error('Mobalytics export did not finish');
            const name = !web.isDestroyed() && heading() || reference.name;
            const variants = parsePlannerExport(await fs.readFile(target));
            finish(null, {
              ...reference, name, pageRead: true, variants,
              variantIndex: variants.length === 1 ? 0 : undefined,
            });
          } catch (error) {
            finish(error);
          }
        });
      };
      session.on('will-download', onDownload);
      window.once('closed', () => finish(new Error('Mobalytics import window was closed')));
      timer = setTimeout(() => finish(new Error('Mobalytics import timed out')), 150000);
      interval = setInterval(async () => {
        if (trying || downloadStarted || web.isDestroyed() || !allowedPage(web.getURL())) return;
        if (reference.variant && guideReference(web.getURL()).variant !== reference.variant) return;
        trying = true;
        try {
          // If the site asks for verification, only the user interacts with it.
          if (await web.executeJavaScript(EXPORT_BUTTON, true)) clearInterval(interval);
        } catch {
          // Navigation may replace the document before the export control appears.
        } finally {
          trying = false;
        }
      }, 1800);
      window.loadURL(reference.url, { extraHeaders: 'Accept-Language: en\n' }).catch((error) => {
        if (!['ERR_ABORTED', 'ERR_HTTP_RESPONSE_CODE_FAILURE'].includes(error.code)) finish(error);
      });
    });
  } finally {
    if (window && !window.isDestroyed()) window.destroy();
    await fs.rm(folder, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { readGuideInBrowser };
