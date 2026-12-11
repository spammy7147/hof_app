import { readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const DEFAULT_DIST_URL = new URL('../dist/', import.meta.url);
const EXPO_BUNDLE_PATH = '/_expo/';

/**
 * Expo 웹 빌드 산출물을 Chrome 확장 규격에 맞게 정리한다.
 * Chrome은 밑줄(`_`)로 시작하는 최상위 디렉터리를 예약하므로 `_expo/`를 `expo/`로 옮기고
 * `index.html`의 번들 경로 참조를 함께 치환한다.
 *
 * @param {string | URL} [distDir]
 */
export async function prepareChromeExtension(distDir = DEFAULT_DIST_URL) {
  const distUrl = toDirectoryUrl(distDir);
  const sourceUrl = new URL('_expo/', distUrl);
  const targetUrl = new URL('expo/', distUrl);
  const indexUrl = new URL('index.html', distUrl);

  await rename(sourceUrl, targetUrl);

  const indexHtml = await readFile(indexUrl, 'utf8');
  if (!indexHtml.includes(EXPO_BUNDLE_PATH)) {
    throw new Error(`Expected ${EXPO_BUNDLE_PATH} in ${fileURLToPath(indexUrl)}.`);
  }

  await writeFile(indexUrl, indexHtml.replaceAll(EXPO_BUNDLE_PATH, '/expo/'));
}

/** @param {string | URL} target */
function toDirectoryUrl(target) {
  if (target instanceof URL) {
    return target.href.endsWith('/') ? target : new URL(`${target.href}/`);
  }
  const resolved = path.resolve(target);
  const url = pathToFileURL(resolved);
  return url.href.endsWith('/') ? url : new URL(`${url.href}/`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  prepareChromeExtension().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
