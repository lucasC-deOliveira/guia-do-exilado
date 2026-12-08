'use strict';
const { screen } = require('electron');
const shared = require('../app/shared.cjs');

// Scales with screen height (1080p = 100%). 0.576 × 1.1: the old 110% is the new 100% (config v16 keeps adjusted sizes).
const BASE_SCALE = 0.6336;

function overlayZoom() {
  const { bounds } = screen.getPrimaryDisplay();
  const user = Number(shared.config?.hud?.scale) || 1;
  return Math.max(0.4, Math.min(3, (bounds.height / 1080) * BASE_SCALE * user));
}

// Taller than the panel usually is: a step with two quest item bonuses plus an alarm needs ~330.
const BASE_HUD = { width: 440, height: 360 };
const BASE_HUD_BAR = { width: 1480, height: 150 };

const SIZE_MIN = 0.6;
const SIZE_MAX = 2.0;

function overlaySize(kind) {
  const v = Number(shared.config?.hud?.sizes?.[kind]);
  return Number.isFinite(v) && v > 0 ? Math.max(SIZE_MIN, Math.min(SIZE_MAX, v)) : 1;
}

function kindZoom(kind) {
  return overlayZoom() * overlaySize(kind);
}

function hudSize() {
  const z = kindZoom('hud');
  const base = shared.config?.hud?.layout === 'bar' ? BASE_HUD_BAR : BASE_HUD;
  return { width: Math.round(base.width * z), height: Math.round(base.height * z) };
}

const ITEM_SCALE = 0.7;

function itemZoom() {
  return overlayZoom() * ITEM_SCALE;
}

function itemWidth() {
  return Math.round(600 * itemZoom());
}

function regexZoom() {
  return overlayZoom() * 0.95;
}

function regexWidth() {
  return Math.round(400 * regexZoom());
}

function macroWidth() {
  return regexWidth();
}

function priceZoom() {
  // Font ~7% larger (text is small in game); the width in design px shrinks by the same ratio.
  return kindZoom('price') * PRICE_FONT_BOOST;
}

const PRICE_FONT_BOOST = 1.07;

function priceWidth() {
  return Math.round((441 / PRICE_FONT_BOOST) * priceZoom());
}

// Zone layouts, gems and runes use plain kindZoom: their text follows the price window through overlay-type.scss.
const COMPARE_SCALE = 1.05;
const COMPARE_WIDTH = 620;

function compareZoom() {
  return kindZoom('compare') * COMPARE_SCALE;
}

function compareWidth() {
  return Math.round(COMPARE_WIDTH * compareZoom());
}

function appZoom() {
  return Math.max(0.8, Math.min(1.6, Number(shared.config?.ui?.appScale) || 1));
}

function zoomOf(win) {
  if (win === shared.itemWin) return itemZoom();
  if (win === shared.compareWin) return compareZoom();
  if (win === shared.priceWin || win === shared.priceTipWin) return priceZoom();
  if (win === shared.regexWin || win === shared.macroWin) return regexZoom();
  if (win === shared.hudWin) return kindZoom('hud');
  if (win === shared.layoutWin) return kindZoom('layouts');
  // --- slot: gems ---
  if (win === shared.gemsWin) return kindZoom('gems');
  // --- slot: tree ---
  if (win === shared.treeWin) return kindZoom('tree');
  // --- slot: stash ---
  if (win === shared.stashWin) return kindZoom('stash');
  // --- slot: runes ---
  if (win === shared.runesWin) return kindZoom('runes');
  if (win === shared.widgetWins?.alarm) return kindZoom('alarm');
  if (win === shared.widgetWins?.note) return kindZoom('note');
  return overlayZoom();
}

function applyZoom(win) {
  if (win && !win.isDestroyed()) win.webContents.setZoomFactor(zoomOf(win));
}

Object.assign(exports, { appZoom, hudSize, applyZoom, overlayZoom, kindZoom, itemWidth, priceWidth, priceZoom, compareZoom, compareWidth, macroWidth, regexWidth, itemZoom });
