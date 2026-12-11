import assert from 'node:assert/strict';
import { access, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { it } from 'node:test';
import { pathToFileURL } from 'node:url';
import { prepareChromeExtension } from '../../../scripts/prepare-chrome-extension.mjs';

async function withTempDist(fn: (distDir: string) => Promise<void>): Promise<void> {
  const distDir = await mkdtemp(path.join(os.tmpdir(), 'hof-prepare-extension-'));
  try {
    await fn(distDir);
  } finally {
    await rm(distDir, { recursive: true, force: true });
  }
}

it('prepareChromeExtension은 _expo 디렉터리를 expo로 옮기고 index.html의 모든 /_expo/ 경로를 치환한다', async () => {
  await withTempDist(async (distDir) => {
    await mkdir(path.join(distDir, '_expo', 'static', 'js'), { recursive: true });
    await writeFile(path.join(distDir, '_expo', 'static', 'js', 'entry.js'), 'console.log("ok");', 'utf8');
    await writeFile(
      path.join(distDir, 'index.html'),
      '<!doctype html><link rel="stylesheet" href="/_expo/static/css/app.css"><script src="/_expo/static/js/entry.js"></script><script src="/assets/keep.js"></script>',
      'utf8',
    );

    await prepareChromeExtension(distDir);

    await assert.rejects(() => access(path.join(distDir, '_expo')), { code: 'ENOENT' });
    assert.equal(
      await readFile(path.join(distDir, 'expo', 'static', 'js', 'entry.js'), 'utf8'),
      'console.log("ok");',
    );
    assert.equal(
      await readFile(path.join(distDir, 'index.html'), 'utf8'),
      '<!doctype html><link rel="stylesheet" href="/expo/static/css/app.css"><script src="/expo/static/js/entry.js"></script><script src="/assets/keep.js"></script>',
    );
  });
});

it('prepareChromeExtension은 index.html에 /_expo/ 참조가 없으면 오류를 던지고 본문을 변경하지 않는다', async () => {
  await withTempDist(async (distDir) => {
    const originalHtml = '<!doctype html><script src="/expo/already.js"></script>';
    await mkdir(path.join(distDir, '_expo'), { recursive: true });
    await writeFile(path.join(distDir, 'index.html'), originalHtml, 'utf8');

    await assert.rejects(
      () => prepareChromeExtension(distDir),
      (error: unknown) => error instanceof Error && error.message.includes('Expected /_expo/ in'),
    );
    assert.equal(await readFile(path.join(distDir, 'index.html'), 'utf8'), originalHtml);
  });
});

it('prepareChromeExtension은 _expo 디렉터리가 없으면 실패하고 index.html을 수정하지 않는다', async () => {
  await withTempDist(async (distDir) => {
    const originalHtml = '<!doctype html><script src="/_expo/app.js"></script>';
    await writeFile(path.join(distDir, 'index.html'), originalHtml, 'utf8');

    await assert.rejects(() => prepareChromeExtension(distDir), { code: 'ENOENT' });
    assert.equal(await readFile(path.join(distDir, 'index.html'), 'utf8'), originalHtml);
  });
});

it('prepareChromeExtension은 끝 슬래시가 없는 file URL 경로도 정상 처리한다', async () => {
  await withTempDist(async (distDir) => {
    await mkdir(path.join(distDir, '_expo'), { recursive: true });
    await writeFile(path.join(distDir, '_expo', 'bundle.js'), 'export {};', 'utf8');
    await writeFile(path.join(distDir, 'index.html'), '<script src="/_expo/bundle.js"></script>', 'utf8');

    await prepareChromeExtension(pathToFileURL(distDir));

    assert.equal(await readFile(path.join(distDir, 'expo', 'bundle.js'), 'utf8'), 'export {};');
    assert.equal(await readFile(path.join(distDir, 'index.html'), 'utf8'), '<script src="/expo/bundle.js"></script>');
  });
});
