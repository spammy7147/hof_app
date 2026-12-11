import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it } from 'node:test';

const scriptPath = path.resolve(__dirname, '../../../scripts/check-ui-design.mjs');

async function runCheckOnFixture(filename: string, content: string) {
  const tempDir = await mkdtemp(path.join(os.tmpdir(), 'hof-check-ui-design-'));
  const filePath = path.join(tempDir, filename);
  try {
    await writeFile(filePath, content, 'utf8');
    return spawnSync(process.execPath, [scriptPath, filePath], { encoding: 'utf8' });
  } finally {
    await rm(tempDir, { recursive: true, force: true });
  }
}

describe('check-ui-design.mjs 정적 디자인 가드레일', () => {
  it('토큰을 준수한 코드와 비색상 URL·문구·CSS 선택자는 통과한다', async () => {
    const result = await runCheckOnFixture(
      'CleanComponent.tsx',
      `
      import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
      import { theme } from '../styles/theme';

      const DOC_URL = 'https://example.com/guide#deadbe';
      const ISSUE_LABEL = '항목 #1234 참고 (rgb 설명 아님)';

      export function CleanComponent({ id, value }: { id: string; value: boolean }) {
        const styleEl = { textContent: '' };
        styleEl.textContent = \`#\${id}::backdrop { background: \${theme.colors.overlay}; }\`;
        return (
          <View style={styles.container}>
            <Text adjustsFontSizeToFit={false} style={styles.title}>{DOC_URL} {ISSUE_LABEL}</Text>
            <TextInput placeholderTextColor={theme.colors.textMuted} />
            <Switch
              value={value}
              thumbColor={theme.colors.primaryInk}
              trackColor={{ false: theme.colors.borderDefault, true: theme.colors.primary }}
            />
          </View>
        );
      }

      const styles = StyleSheet.create({
        dot: { backgroundColor: theme.colors.primary, height: 6, width: 6 },
        insertionLine: { backgroundColor: theme.colors.primary, height: 3 },
        button: { backgroundColor: theme.colors.primaryFill, color: theme.colors.primaryInk },
        deleteAction: { backgroundColor: theme.colors.dangerFill },
        container: {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.borderSubtle,
          borderLeftWidth: 0,
          paddingTop: theme.layout.screenPadding,
          paddingHorizontal: theme.layout.screenPadding,
          paddingBottom: theme.spacing.xxl,
          transform: [{ scale: 1 }],
        },
        title: {
          color: theme.colors.text,
          fontSize: theme.fontSize.title,
          lineHeight: theme.lineHeight.title,
          fontWeight: theme.fontWeight.bold,
        },
      });
      `,
    );

    assert.equal(result.status, 0, `종료 코드 0을 기대했지만 stderr 발생:\n${result.stderr}`);
  });

  it('텍스트용 색상을 솔리드 버튼·배지 배경에 쓰거나 공용 스위치 트랙을 덮어쓰면 차단한다', async () => {
    const result = await runCheckOnFixture(
      'Contrast.tsx',
      `
      import { CompactSwitch as Toggle } from '../components/CompactSwitch';

      const button = { backgroundColor: theme.colors.primary };
      const label = { color: theme.colors.primaryInk };
      const badge = { backgroundColor: failed ? theme.colors.danger : theme.colors.primaryFill, color: theme.colors.primaryInk };
      const inline = <Pressable style={{ backgroundColor: theme.colors.danger }} />;
      const toggle = <Toggle value={true} trackColor={{
        false: theme.colors.borderDefault, 'true': theme.colors.primary,
      }} />;
      `,
    );

    assert.equal(result.status, 1);
    assert.match(result.stderr, /Contrast\.tsx:4 .*primaryFill/);
    assert.match(result.stderr, /Contrast\.tsx:6 .*dangerFill/);
    assert.match(result.stderr, /Contrast\.tsx:7 .*dangerFill/);
    assert.match(result.stderr, /Contrast\.tsx:8 .*CompactSwitch.*trackColor/);
  });

  it('스타일·JSX·CSS 템플릿·일반 상수 및 객체의 원시 #hex 색상을 차단한다', async () => {
    const result = await runCheckOnFixture(
      'RawHexColors.tsx',
      `
      import { StyleSheet, Switch, TextInput, View } from 'react-native';

      const C = '#fff';
      const PALETTE = { warn: '#fff' };

      export function RawHexColors({ id }: { id: string }) {
        const style = { textContent: '' };
        style.textContent = \`#\${id}::backdrop { background: #0008; }\`;
        return (
          <View style={{ backgroundColor: '#161A22', boxShadow: '0 16px 48px #0008' }}>
            <TextInput placeholderTextColor="#8E97A6" />
            <Switch trackColor={{ false: '#333', true: '#E5B55C' }} thumbColor="#12100B80" />
            {C}{PALETTE.warn}
          </View>
        );
      }

      export const styles = StyleSheet.create({
        box: { borderTopColor: '#fff' },
      });
      `,
    );

    assert.notEqual(result.status, 0, '원시 hex 색상에 대해 실패해야 합니다.');
    assert.match(result.stderr, /RawHexColors\.tsx:4 .*theme\.colors/);
    assert.match(result.stderr, /RawHexColors\.tsx:5 .*theme\.colors/);
    assert.match(result.stderr, /backgroundColor/);
    assert.match(result.stderr, /boxShadow/);
    assert.match(result.stderr, /placeholderTextColor/);
    assert.match(result.stderr, /trackColor/);
    assert.match(result.stderr, /thumbColor/);
    assert.match(result.stderr, /borderTopColor/);
    assert.match(result.stderr, /textContent/);
  });

  it('스타일과 일반 문자열·템플릿의 rgb() 및 rgba() 원시 색상을 차단한다', async () => {
    const result = await runCheckOnFixture(
      'RawRgbColors.tsx',
      `
      import { StyleSheet, View } from 'react-native';

      const OVERLAY = 'rgba(0, 0, 0, 0.5)';
      const DYNAMIC_OVERLAY = (alpha: number) => \`rgba(229, 181, 92, \${alpha})\`;

      export function RawRgbColors({ alpha }: { alpha: number }) {
        return <View style={{ backgroundColor: \`rgba(229, 181, 92, \${alpha})\` }}>{OVERLAY}{DYNAMIC_OVERLAY(alpha)}</View>;
      }

      export const styles = StyleSheet.create({
        card: {
          color: 'rgb(242, 244, 248)',
          borderColor: 'rgba(255, 255, 255, 0.08)',
        },
      });
      `,
    );

    assert.notEqual(result.status, 0, '원시 rgb/rgba 색상에 대해 실패해야 합니다.');
    assert.match(result.stderr, /RawRgbColors\.tsx:4 .*theme\.colors/);
    assert.match(result.stderr, /RawRgbColors\.tsx:5 .*theme\.colors/);
    assert.match(result.stderr, /backgroundColor/);
    assert.match(result.stderr, /color/);
    assert.match(result.stderr, /borderColor/);
  });

  it('문자열·숫자 형태의 fontWeight 800 및 900을 차단한다', async () => {
    const result = await runCheckOnFixture(
      'HeavyWeights.tsx',
      `
      import { StyleSheet } from 'react-native';

      export const styles = StyleSheet.create({
        str800: { fontWeight: '800' },
        str900: { fontWeight: '900' },
        num800: { fontWeight: 800 },
        num900: { fontWeight: 900 },
      });
      `,
    );

    assert.notEqual(result.status, 0, '800/900 fontWeight에 대해 실패해야 합니다.');
    const matches = result.stderr.match(/fontWeight: theme\.fontWeight 토큰\(400~700\)을 사용하세요\. 800\/900은 금지입니다\./g) ?? [];
    assert.equal(matches.length, 4, `4건의 굵기 위반을 기대했지만 stderr:\n${result.stderr}`);
  });

  it('0보다 큰 borderLeftWidth와 adjustsFontSizeToFit 사용을 차단한다', async () => {
    const result = await runCheckOnFixture(
      'ForbiddenLayoutProps.tsx',
      `
      import { StyleSheet, Text, View } from 'react-native';

      export function ForbiddenLayoutProps() {
        return (
          <View style={styles.accent}>
            <Text adjustsFontSizeToFit>자동 축소 1</Text>
            <Text adjustsFontSizeToFit={true}>자동 축소 2</Text>
          </View>
        );
      }

      const styles = StyleSheet.create({
        accent: {
          borderLeftWidth: 3,
        },
        textProp: {
          adjustsFontSizeToFit: true,
        },
      });
      `,
    );

    assert.notEqual(result.status, 0, 'borderLeftWidth 및 adjustsFontSizeToFit에 대해 실패해야 합니다.');
    assert.match(result.stderr, /borderLeftWidth: 왼쪽 강조 테두리는 금지입니다\./);
    const fitMatches = result.stderr.match(/adjustsFontSizeToFit: 글자 자동 축소는 금지입니다\./g) ?? [];
    assert.equal(fitMatches.length, 3, `3건의 adjustsFontSizeToFit 위반을 기대했지만 stderr:\n${result.stderr}`);
  });

  it('같은 스타일 객체에 간격 shorthand와 longhand를 함께 지정하면 차단한다', async () => {
    const result = await runCheckOnFixture(
      'ShorthandSpacing.tsx',
      `
      import { StyleSheet } from 'react-native';
      import { theme } from '../styles/theme';

      export const styles = StyleSheet.create({
        padConflict: {
          padding: theme.layout.screenPadding,
          paddingBottom: theme.spacing.xxl,
        },
        marginConflict: {
          margin: theme.spacing.sm,
          marginTop: theme.spacing.lg,
        },
        axisConflict: {
          paddingHorizontal: theme.spacing.md,
          paddingRight: theme.spacing.xl,
        },
      });
      `,
    );

    assert.notEqual(result.status, 0, '간격 shorthand+longhand 혼용에 대해 실패해야 합니다.');
    assert.match(result.stderr, /padding \+ paddingBottom: 간격의 shorthand와 longhand를 함께 지정하지 마세요\./);
    assert.match(result.stderr, /margin \+ marginTop: 간격의 shorthand와 longhand를 함께 지정하지 마세요\./);
    assert.match(result.stderr, /paddingHorizontal \+ paddingRight: 간격의 shorthand와 longhand를 함께 지정하지 마세요\./);
  });

  it('기존 여백·글자 크기·행간·scale·글자 확대 비활성화 위반을 계속 차단한다', async () => {
    const result = await runCheckOnFixture(
      'ExistingGuardrails.tsx',
      `
      import { StyleSheet, Text, View } from 'react-native';

      export function ExistingGuardrails() {
        return (
          <View style={styles.box}>
            <Text allowFontScaling={false} maxFontSizeMultiplier={1}>text</Text>
          </View>
        );
      }

      const styles = StyleSheet.create({
        box: {
          padding: 12,
          fontSize: 14,
          lineHeight: 20,
          transform: [{ scale: 0.9 }],
        },
      });
      `,
    );

    assert.notEqual(result.status, 0, '기존 최대 밀도 가드레일 위반에 대해 실패해야 합니다.');
    assert.match(result.stderr, /padding: 공통 theme 토큰을 사용하세요\./);
    assert.match(result.stderr, /fontSize: 공통 theme 토큰을 사용하세요\./);
    assert.match(result.stderr, /lineHeight: 공통 theme 토큰을 사용하세요\./);
    assert.match(result.stderr, /화면 축소는 실제 크기·여백 토큰으로 구현하세요\./);
    assert.match(result.stderr, /기기 글자 확대를 유지하세요\./);
    assert.match(result.stderr, /글자 확대를 1배로 제한하지 마세요\./);
  });
});
