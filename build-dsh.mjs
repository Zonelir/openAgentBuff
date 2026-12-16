import {copyFile} from 'node:fs/promises';
for (const [from,to] of [
  ['packages/core/dist/index.js','core.js'],
  ['skills/prompt-improver/SKILL.md','SKILL.md'],
  ['LICENSE','LICENSE']
]) await copyFile(new URL(from,import.meta.url),new URL(`dsh/${to}`,import.meta.url));
