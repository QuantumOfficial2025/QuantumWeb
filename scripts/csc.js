'use strict';
// The C# compiler that is part of every Windows 10 and 11.
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

const windows = process.env.SystemRoot || 'C:\\Windows';
const compiler = path.join(windows, 'Microsoft.NET/Framework64/v4.0.30319/csc.exe');
const root = path.join(__dirname, '..');

/** Compile C# files into a program with QuantumWeb's icon and this title and version. */
function compile(sources, out, { title, version, resources = [], gui = true }) {
  if (!fs.existsSync(compiler)) throw new Error('The C# compiler of .NET Framework 4 is missing.');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qw-csc-'));
  try {
    const info = path.join(dir, 'Info.cs');
    const [product, year] = [JSON.stringify('QuantumWeb'), new Date().getFullYear()];
    fs.writeFileSync(info, `using System.Reflection;\n[assembly: AssemblyTitle(${JSON.stringify(title)})]\n[assembly: AssemblyProduct(${product})]\n[assembly: AssemblyCompany(${product})]\n[assembly: AssemblyCopyright("${year} QuantumWeb")]\n[assembly: AssemblyVersion("${version}.0")]\n[assembly: AssemblyFileVersion("${version}.0")]\n[assembly: AssemblyInformationalVersion("${version}")]\n${sources.length ? '' : 'static class Empty { static void Main() { } }\n'}`);
    execFileSync(compiler, ['/nologo', '/optimize+', '/codepage:65001', '/platform:x64', `/target:${gui ? 'winexe' : 'exe'}`, `/out:${out}`, `/win32icon:${path.join(root, 'build/icon.ico')}`,
      '/r:System.IO.Compression.dll', '/r:System.Windows.Forms.dll', '/r:System.Drawing.dll', ...resources.map(([file, name]) => `/resource:${file},${name}`), info, ...sources], { cwd: dir, stdio: ['ignore', 'inherit', 'inherit'] });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}

module.exports = { compile, windows };
