'use strict';
// Makes build/icon.ico from build/icon.png. Only needed when the picture changes:
//   electron scripts/icon.js
const fs = require('fs');
const path = require('path');
const { app, nativeImage } = require('electron');

const build = path.join(__dirname, '../build');
const image = nativeImage.createFromPath(path.join(build, 'icon.png'));
const pictures = [16, 24, 32, 48, 64, 128, 256].map((size) => ({ size, png: image.resize({ width: size, height: size, quality: 'best' }).toPNG() }));
const head = Buffer.alloc(6 + pictures.length * 16);
head.writeUInt16LE(1, 2);
head.writeUInt16LE(pictures.length, 4);
let at = head.length;
pictures.forEach(({ size, png }, i) => {
  const o = 6 + i * 16;
  head[o] = size % 256;
  head[o + 1] = size % 256;
  head.writeUInt16LE(1, o + 4);
  head.writeUInt16LE(32, o + 6);
  head.writeUInt32LE(png.length, o + 8);
  head.writeUInt32LE(at, o + 12);
  at += png.length;
});
fs.writeFileSync(path.join(build, 'icon.ico'), Buffer.concat([head, ...pictures.map((p) => p.png)]));
console.log('Wrote build/icon.ico');
app.exit(0);
