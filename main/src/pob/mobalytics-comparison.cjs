'use strict';

const { createHash } = require('node:crypto');
const fs = require('node:fs/promises');
const path = require('node:path');
const { exportMobalyticsVariant } = require('./mobalytics-pob.cjs');

function createMobalyticsComparisonCache(tempPath) {
  let directory;
  const builds = new Map();

  async function buildPath(options) {
    const key = createHash('sha256').update(JSON.stringify({
      variant: options.variant,
      profile: options.buildMeta,
      source: options.profile.mobalyticsGuide?.url,
      pobPath: options.pobPath,
    })).digest('hex');
    if (!builds.has(key)) {
      const pending = (async () => {
        const build = await exportMobalyticsVariant(options);
        if (options.variant.passiveCount > 0 && !build.allocatedPassives) {
          throw Object.assign(new Error('The converted guide has no passive allocations.'), { code: 'MOBALYTICS_TREE_MISSING' });
        }
        directory ??= fs.mkdtemp(path.join(tempPath, 'gde-pob-compare-'));
        const file = path.join(await directory, `${key}.xml`);
        await fs.writeFile(file, build.xml, 'utf8');
        return file;
      })();
      builds.set(key, pending);
      pending.catch(() => builds.delete(key));
    }
    return builds.get(key);
  }

  async function clear() {
    const files = await Promise.allSettled(builds.values());
    builds.clear();
    await Promise.allSettled(files.filter((file) => file.status === 'fulfilled').map((file) => fs.unlink(file.value)));
    if (directory) {
      const folder = await directory.catch(() => null);
      if (folder) await fs.rmdir(folder).catch(() => {});
      directory = undefined;
    }
  }

  return { buildPath, clear };
}

module.exports = { createMobalyticsComparisonCache };
