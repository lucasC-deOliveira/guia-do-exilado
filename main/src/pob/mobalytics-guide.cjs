'use strict';

const HOSTS = new Set(['mobalytics.gg', 'www.mobalytics.gg']);
const GUIDE_PATH = /^\/poe-2\/(?:profile\/[\w-]+\/)?builds\/[\w-]+\/?$/i;

function guideUrl(input) {
  const url = new URL(input);
  if (url.protocol !== 'https:' || !HOSTS.has(url.hostname) || url.port ||
      url.username || url.password || !GUIDE_PATH.test(url.pathname)) {
    throw new Error('Expected a public Mobalytics PoE 2 build URL');
  }
  return url;
}

function guideReference(input) {
  const url = guideUrl(input);
  const variant = [...url.searchParams].find(([key, value]) =>
    key.startsWith('ws-') && /^activeVariantId,[\w-]+$/.test(value),
  )?.[1].split(',')[1];
  const name = url.pathname.replace(/\/$/, '').split('/').pop().replace(/-/g, ' ');
  return { url: url.href, name: name.slice(0, 140), variant, pageRead: false };
}

module.exports = { guideReference };
