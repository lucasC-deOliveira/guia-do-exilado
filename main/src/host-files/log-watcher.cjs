'use strict';
// Only reads the Client.txt the game writes to disk; no interaction with the game process.
const fs = require('node:fs');
const { StringDecoder } = require('node:string_decoder');

const BACKSCAN_BYTES = 3 * 1024 * 1024;
const POLL_MS = 500;

// Anchored on the "] " of system lines, so a chat message quoting the same text does not count.
const RE_AREA = /\] Generating level (\d+) area "([^"]+)"(?: with seed (\d+))?/;
const RE_LEVEL = /\] : (.+?) \(([^)]+)\) is now level (\d+)/;
// Login screen, game start (log opening) and character death lines.
const RE_DEATH = /] : (.+?) (?:has been slain|has committed suicide).?$/;
const RE_LOGIN = /\] connected to [^ ]*\.login\.|^[\d/: ]*\*{5} LOG FILE OPENING/i;
const RE_TIME = /^(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2})/;

// Bugged area IDs in PoE2.
const BUGGED_IDS = { c_g2_9_2_: 'c_g2_9_2', c_g3_16_: 'c_g3_16' };

function parseLine(line) {
  const time = (RE_TIME.exec(line) || [])[1] || null;
  let m = RE_AREA.exec(line);
  if (m) {
    let areaId = m[2].toLowerCase();
    if (BUGGED_IDS[areaId]) areaId = BUGGED_IDS[areaId];
    // Some areas show up with a "c_" prefix in the log; the data uses the ID without it.
    areaId = areaId.replace(/^c_(?=(g|p)\d)/, '');
    return { type: 'area', areaId, areaLevel: Number(m[1]), seed: m[3] || null, time };
  }
  m = RE_LEVEL.exec(line);
  if (m) return { type: 'level', character: m[1].trim(), className: m[2].trim(), level: Number(m[3]), time };
  m = RE_DEATH.exec(line);
  if (m) return { type: 'death', character: m[1].trim(), time };
  if (RE_LOGIN.test(line)) return { type: 'login', time };
  return null;
}

class LogWatcher {
  constructor(emit, onCharacterLevel = () => {}) {
    this.emit = emit;
    this.onCharacterLevel = onCharacterLevel;
    this.file = null;
    this.offset = 0;
    this.partial = '';
    this.decoder = null;
    this.timer = null;
    this.reading = false;
    this.character = '';
  }

  setCharacter(name) {
    this.character = (name || '').trim().toLowerCase();
  }

  start(file) {
    this.stop();
    this.file = file;
    this.partial = '';
    this.decoder = null;
    if (!file) {
      this.emit({ type: 'status', file: null, ok: false, error: 'not-found' });
      return;
    }
    try {
      this.recover();
    } catch (err) {
      // Not readable yet (drive not ready, log not created): the history is recovered on the first successful poll.
      this.offset = null;
      this.emit({ type: 'status', file, ok: false, error: err.code || err.message });
    }
    this.timer = setInterval(() => this.poll(), POLL_MS);
  }

  recover() {
    const { size } = fs.statSync(this.file);
    this.backscan(size);
    this.offset = size;
    this.emit({ type: 'status', file: this.file, ok: true });
  }

  stop() {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  backscan(size) {
    const start = Math.max(0, size - BACKSCAN_BYTES);
    const len = size - start;
    if (len <= 0) return;
    const fd = fs.openSync(this.file, 'r');
    try {
      const buf = Buffer.alloc(len);
      fs.readSync(fd, buf, 0, len, start);
      const lines = buf.toString('utf8').split(/\r?\n/);
      let lastArea = null;
      let lastLevel = null;
      const characterLevels = new Map();
      let loginAfterArea = false;
      for (const line of lines) {
        const ev = parseLine(line);
        if (!ev) continue;
        if (ev.type === 'area') {
          lastArea = ev;
          loginAfterArea = false;
        } else if (ev.type === 'login') loginAfterArea = true;
        else if (ev.type === 'level') {
          const name = ev.character.toLowerCase();
          characterLevels.set(name, ev);
          if (!this.character || name === this.character) lastLevel = ev;
        }
      }
      for (const ev of characterLevels.values()) this.onCharacterLevel(ev);
      if (lastLevel) this.emit({ ...lastLevel, initial: true });
      if (lastArea) this.emit({ ...lastArea, initial: true });
      // Last event was a login with no area after it: the player is on the login/character selection screen.
      if (loginAfterArea) this.emit({ type: 'login', time: null, initial: true });
    } finally {
      fs.closeSync(fd);
    }
  }

  poll() {
    if (this.reading || !this.file) return;
    this.reading = true;
    try {
      let st;
      try {
        st = fs.statSync(this.file);
      } catch {
        return; // file disappeared for a moment (the game is recreating the log)
      }
      if (this.offset === null) return this.recover(); // old lines are history, never live events
      if (st.size < this.offset) {
        // File was recreated/truncated (e.g. LatestClient.txt in a new session).
        this.offset = 0;
        this.partial = '';
        this.decoder = null;
      }
      if (st.size === this.offset) return;
      const len = st.size - this.offset;
      const fd = fs.openSync(this.file, 'r');
      const buf = Buffer.alloc(len);
      try {
        fs.readSync(fd, buf, 0, len, this.offset);
      } finally {
        fs.closeSync(fd);
      }
      this.offset = st.size;
      // A letter split between two reads (e.g. "ã") is completed on the next read.
      this.decoder ??= new StringDecoder('utf8');
      const text = this.partial + this.decoder.write(buf);
      const lines = text.split(/\r?\n/);
      this.partial = lines.pop() || '';
      for (const line of lines) {
        const ev = parseLine(line);
        if (!ev) continue;
        if (ev.type === 'level') this.onCharacterLevel(ev);
        if ((ev.type === 'level' || ev.type === 'death') && this.character && ev.character.toLowerCase() !== this.character) continue;
        this.emit({ ...ev, initial: false });
      }
    } catch (err) {
      this.emit({ type: 'status', file: this.file, ok: false, error: err.code || err.message });
    } finally {
      this.reading = false;
    }
  }
}

module.exports = { LogWatcher };
