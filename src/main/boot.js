'use strict';
// The first file to run. It only picks the version to start, so keep it small:
// updates can't replace this file, only Setup can.
const path = require('path');
const { app } = require('electron');
const { choose, setTries, triesOf } = require('./versions');

const own = path.join(__dirname, '../..');
const folder = app.isPackaged ? choose(own, path.join(process.resourcesPath, 'updates'), process.versions.electron) : own;
if (folder === own) require('./main');
else {
  setTries(folder, triesOf(folder) + 1); // main.js sets this back once the browser runs
  try { require(path.join(folder, 'src/main/main.js')); } catch (err) {
    console.error('The update could not start:', err);
    setTries(folder, 99);
    app.relaunch();
    app.exit(1);
  }
}
