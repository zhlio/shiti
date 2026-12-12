// Chromium must exit before its profile is removed: it can flush files on shutdown.
const fs = require('node:fs');

async function closeBrowser(browser, profile) {
  if (browser.exitCode === null && browser.signalCode === null) {
    await new Promise((resolve, reject) => {
      const force = setTimeout(() => browser.kill('SIGKILL'), 3000);
      const exited = () => { clearTimeout(force); browser.removeListener('error', failed); resolve(); };
      const failed = error => { clearTimeout(force); browser.removeListener('exit', exited); reject(error); };
      browser.once('exit', exited);
      browser.once('error', failed);
      browser.kill();
    });
  }
  fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

module.exports = { closeBrowser };
