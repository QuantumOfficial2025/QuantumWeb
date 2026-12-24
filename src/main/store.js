'use strict';
// Small JSON-file store: writes are debounced and atomic (temp file + rename),
// and a corrupt file is set aside instead of being silently overwritten.
const fs = require('fs');
const path = require('path');

const all = new Set();

class JsonStore {
  constructor(file, fallback) {
    this.file = file;
    this.timer = null;
    this.data = fallback;
    try {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch (err) {
      if (err.code !== 'ENOENT') {
        try { fs.renameSync(file, `${file}.corrupt-${Date.now()}`); } catch { /* keep going with defaults */ }
        console.error(`Could not read ${path.basename(file)}, starting fresh:`, err.message);
      }
    }
    all.add(this);
  }

  save() {
    if (this.timer) return;
    this.timer = setTimeout(() => this.flush(), 400);
  }

  flush() {
    clearTimeout(this.timer);
    this.timer = null;
    try {
      fs.mkdirSync(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.data));
      fs.renameSync(tmp, this.file);
    } catch (err) {
      console.error(`Could not save ${path.basename(this.file)}:`, err.message);
    }
  }

  static flushAll() {
    for (const s of all) if (s.timer) s.flush();
  }
}

module.exports = { JsonStore };
