/** Android nativeBuildVersion 문자열을 안전한 양의 정수 versionCode로 파싱한다. */
export function parseAndroidVersionCode(nativeBuildVersion: string | null): number {
  if (nativeBuildVersion == null || !/^\d+$/.test(nativeBuildVersion)) {
    throw new Error('Android versionCode is unavailable.');
  }
  const versionCode = Number(nativeBuildVersion);
  if (!Number.isSafeInteger(versionCode) || versionCode < 1) {
    throw new Error('Android versionCode is invalid.');
  }
  return versionCode;
}

/** 구형 `major.minor.0+build` 릴리스 버전 표기를 `major.minor.build`로 정규화한다. */
export function formatReleaseVersionName(versionName: string): string {
  const legacy = /^(\d+)\.(\d+)\.0\+(\d+)$/.exec(versionName.trim());
  return legacy ? `${legacy[1]}.${legacy[2]}.${legacy[3]}` : versionName;
}
