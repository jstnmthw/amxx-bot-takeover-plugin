/**
 * package-release.ts — assembles an install-ready release of the takeover plugin.
 *
 * AMXXPack compiles the .sma; this script does what AMXXPack does not: it stages the
 * compiled .amxx alongside the config and language files into a server-shaped tree,
 * writes a plugins.ini snippet + INSTALL.txt, and zips it. Run via `pnpm package`.
 */
import { mkdir, copyFile, writeFile, rm, stat, readFile } from 'node:fs/promises';
import { createWriteStream } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import archiver from 'archiver';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const PATHS = {
  packageJson: path.join(ROOT, 'package.json'),
  compiledPlugin: path.join(ROOT, 'dist', 'addons', 'amxmodx', 'plugins', 'takeover.amxx'),
  configSource: path.join(ROOT, 'assets', 'addons', 'amxmodx', 'configs', 'takeover.cfg'),
  langSource: path.join(ROOT, 'assets', 'addons', 'amxmodx', 'data', 'lang', 'takeover.txt'),
  releaseDir: path.join(ROOT, 'release'),
};

async function exists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

function archiveDir(
  srcDir: string,
  outPath: string,
  format: archiver.Format,
  options: archiver.ArchiverOptions,
): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    const output = createWriteStream(outPath);
    const archive = archiver(format, options);
    output.on('close', () => {
      resolve();
    });
    output.on('error', reject);
    archive.on('error', reject);
    archive.pipe(output);
    archive.directory(srcDir, false);
    void archive.finalize();
  });
}

async function sha256(file: string): Promise<string> {
  return createHash('sha256').update(await readFile(file)).digest('hex');
}

async function main(): Promise<void> {
  const pkg = JSON.parse(await readFile(PATHS.packageJson, 'utf8')) as {
    name?: string;
    version?: string;
  };
  const name = pkg.name ?? 'amxx-bot-takeover-plugin';
  const version = pkg.version ?? '0.0.0';

  if (!(await exists(PATHS.compiledPlugin))) {
    console.error(`✗ Compiled plugin not found:\n    ${PATHS.compiledPlugin}`);
    console.error('  Run `pnpm build` first.');
    process.exit(1);
  }

  const releaseName = `${name}-v${version}`;
  const stageRoot = path.join(PATHS.releaseDir, releaseName);
  const addons = path.join(stageRoot, 'addons', 'amxmodx');

  await rm(stageRoot, { recursive: true, force: true });
  await mkdir(path.join(addons, 'plugins'), { recursive: true });
  await mkdir(path.join(addons, 'configs'), { recursive: true });
  await mkdir(path.join(addons, 'data', 'lang'), { recursive: true });

  await copyFile(PATHS.compiledPlugin, path.join(addons, 'plugins', 'takeover.amxx'));
  await copyFile(PATHS.configSource, path.join(addons, 'configs', 'takeover.cfg'));
  await copyFile(PATHS.langSource, path.join(addons, 'data', 'lang', 'takeover.txt'));

  await writeFile(
    path.join(stageRoot, 'plugins-ini-snippet.txt'),
    `; AMXX Bot Takeover plugin v${version}\ntakeover.amxx\n`,
    'utf8',
  );

  const installText = [
    `AMXX Bot Takeover plugin v${version} — installation`,
    '',
    'Copy the following into your Counter-Strike 1.6 server, preserving paths:',
    '',
    '  addons/amxmodx/plugins/takeover.amxx',
    '  addons/amxmodx/configs/takeover.cfg',
    '  addons/amxmodx/data/lang/takeover.txt',
    '',
    'Then add this line to addons/amxmodx/configs/plugins.ini:',
    '',
    '  takeover.amxx',
    '',
    'Restart the server or change the map so AMX Mod X loads the plugin.',
    'Verify with the server console command:  amxx plugins',
    '',
  ].join('\n');
  await writeFile(path.join(stageRoot, 'INSTALL.txt'), installText, 'utf8');

  const zipPath = path.join(PATHS.releaseDir, `${releaseName}.zip`);
  const tarballPath = path.join(PATHS.releaseDir, `${releaseName}.tar.gz`);
  await archiveDir(stageRoot, zipPath, 'zip', { zlib: { level: 9 } });
  await archiveDir(stageRoot, tarballPath, 'tar', { gzip: true, gzipOptions: { level: 9 } });

  // Checksums for the archives, so server admins can verify a download with
  // `sha256sum -c SHA256SUMS`. Two-space separator = coreutils text-mode format.
  const sumsPath = path.join(PATHS.releaseDir, 'SHA256SUMS');
  const sumLines = await Promise.all(
    [zipPath, tarballPath].map(async (a) => `${await sha256(a)}  ${path.basename(a)}`),
  );
  await writeFile(sumsPath, sumLines.join('\n') + '\n', 'utf8');

  const pluginStat = await stat(path.join(addons, 'plugins', 'takeover.amxx'));
  console.log('✓ Release packaged');
  console.log(`    folder: ${stageRoot}`);
  console.log(`    zip:    ${zipPath}`);
  console.log(`    tar.gz: ${tarballPath}`);
  console.log(`    sums:   ${sumsPath}`);
  console.log(`    plugin: takeover.amxx (${String(pluginStat.size)} bytes)`);
  console.log('');
  console.log('Install: copy the addons/ tree into your server, add `takeover.amxx` to');
  console.log('plugins.ini, then restart or change map. See INSTALL.txt in the release folder.');
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
