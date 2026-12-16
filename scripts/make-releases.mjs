import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
const execFileAsync = promisify(execFile);

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const releaseRoot = resolve(root, '..', 'releases');
const openRoot = join(releaseRoot, 'agentbuff-open-0.1.0');
const closedRoot = join(releaseRoot, 'agentbuff-closed-0.1.0');

async function copyVersion(destination) {
  await rm(destination, { recursive: true, force: true });
  await mkdir(dirname(destination), { recursive: true });
  await cp(root, destination, {
    recursive: true,
    filter(source) {
      return !source.includes('/node_modules/')
        && !source.includes('/.pnpm-store/')
        && !source.includes('/coverage/')
        && !source.endsWith('.DS_Store')
        && !source.endsWith('.zip');
    },
  });
}

async function replace(path, replacements) {
  let text = await (await import('node:fs/promises')).readFile(path, 'utf8');
  for (const [from, to] of replacements) text = text.replaceAll(from, to);
  await writeFile(path, text);
}

async function archive(sourceDir, target) {
  await execFileAsync('zip', ['-qr', target, '.'], { cwd: sourceDir });
}

await copyVersion(openRoot);
await copyVersion(closedRoot);

await rm(join(openRoot, 'benchmark'), { recursive: true, force: true });
await replace(join(openRoot, 'package.json'), [
  ['"license": "UNLICENSED"', '"license": "MIT"'],
  ['    "benchmark": "node benchmark/run.mjs",\n', ''],
]);
await replace(join(openRoot, 'packages/core/package.json'), [['"license": "UNLICENSED"', '"license": "MIT"']]);
await replace(join(openRoot, 'dsh/package.json'), [['"license":"UNLICENSED"', '"license":"MIT"']]);
await replace(join(openRoot, 'README.md'), [
  ['This project is proprietary and is not licensed for public redistribution. Keep the source repository private. The rights holder named in [LICENSE](LICENSE) is 中算万相（北京）智能科技有限公司. Commercial use requires a separate written authorization. The DSH bundle contains JavaScript that users may inspect; the proprietary terms restrict reuse but do not technically conceal the code. This notice is not a legal opinion or certification of ownership or independent authorship.', 'This project is distributed under the MIT License. See [LICENSE](LICENSE).'],
]);
await writeFile(join(openRoot, 'LICENSE'), `MIT License\n\nCopyright (c) 2026 中算万相（北京）智能科技有限公司\n\nPermission is hereby granted, free of charge, to any person obtaining a copy\nof this software and associated documentation files (the "Software"), to deal\nin the Software without restriction, including without limitation the rights\nto use, copy, modify, merge, publish, distribute, sublicense, and/or sell\ncopies of the Software, and to permit persons to whom the Software is\nfurnished to do so, subject to the following conditions:\n\nThe above copyright notice and this permission notice shall be included in all\ncopies or substantial portions of the Software.\n\nTHE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR\nIMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,\nFITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE\nAUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER\nLIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,\nOUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE\nSOFTWARE.\n`);
await writeFile(join(openRoot, 'dsh/LICENSE'), await (await import('node:fs/promises')).readFile(join(openRoot, 'LICENSE')));

await mkdir(releaseRoot, { recursive: true });
await archive(openRoot, join(releaseRoot, 'agentbuff-open-0.1.0.zip'));
await archive(closedRoot, join(releaseRoot, 'agentbuff-closed-0.1.0.zip'));
console.log(`Open release: ${openRoot}`);
console.log(`Closed release: ${closedRoot}`);
