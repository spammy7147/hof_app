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

describe('check-ui-design.mjs static guardrail', () => {
  it('exits 0 for clean tokenized code including non-color URLs, IDs, and CSS selectors', async () => {
    const result = await runCheckOnFixture(
      'CleanComponent.tsx',
      `
      import { StyleSheet, Switch, Text, TextInput, View } from 'react-native';
      import { theme } from '../styles/theme';

      const DOC_URL = 'https://example.com/guide#deadbe';
      const ISSUE_LABEL = '티켓 #1234 참고 (rgb 설명 아님)';

      export function CleanComponent({ id, value }: { id: string; value: boolean }) {
        const styleEl = { textContent: '' };
        styleEl.textContent = \`#\${id}::backdrop { background: \${theme.colors.overlay}; }\`;
        return (
          <View style={styles.container}>
            <Text style={styles.title}>{DOC_URL} {ISSUE_LABEL}</Text>
            <TextInput placeholderTextColor={theme.colors.textMuted} />
            <Switch
              value={value}
              thumbColor={theme.colors.primaryInk}
              trackColor={{ false: theme.colors.border, true: theme.colors.primary }}
            />
          </View>
        );
      }

      const styles = StyleSheet.create({
        container: {
          backgroundColor: theme.colors.surface,
          borderColor: theme.colors.borderSubtle,
          padding: 0,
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

    assert.equal(result.status, 0, `expected exit 0, got stderr:\n${result.stderr}`);
  });

  it('fails on raw #hex color literals in style properties, JSX props, and CSS templates', async () => {
    const result = await runCheckOnFixture(
      'RawHexColors.tsx',
      `
      import { StyleSheet, Switch, TextInput, View } from 'react-native';

      export function RawHexColors({ id }: { id: string }) {
        const style = { textContent: '' };
        style.textContent = \`#\${id}::backdrop { background: #0008; }\`;
        return (
          <View style={{ backgroundColor: '#161A22', boxShadow: '0 16px 48px #0008' }}>
            <TextInput placeholderTextColor="#8E97A6" />
            <Switch trackColor={{ false: '#333', true: '#E5B55C' }} thumbColor="#12100B80" />
          </View>
        );
      }

      export const styles = StyleSheet.create({
        box: { borderTopColor: '#fff' },
      });
      `,
    );

    assert.notEqual(result.status, 0, 'expected non-zero exit for raw hex colors');
    assert.match(result.stderr, /theme\.colors/);
    assert.match(result.stderr, /backgroundColor/);
    assert.match(result.stderr, /boxShadow/);
    assert.match(result.stderr, /placeholderTextColor/);
    assert.match(result.stderr, /trackColor/);
    assert.match(result.stderr, /thumbColor/);
    assert.match(result.stderr, /borderTopColor/);
    assert.match(result.stderr, /textContent/);
  });

  it('fails on raw rgb() and rgba() color literals including template expressions', async () => {
    const result = await runCheckOnFixture(
      'RawRgbColors.tsx',
      `
      import { StyleSheet, View } from 'react-native';

      export function RawRgbColors({ alpha }: { alpha: number }) {
        return <View style={{ backgroundColor: \`rgba(229, 181, 92, \${alpha})\` }} />;
      }

      export const styles = StyleSheet.create({
        card: {
          color: 'rgb(242, 244, 248)',
          borderColor: 'rgba(255, 255, 255, 0.08)',
        },
      });
      `,
    );

    assert.notEqual(result.status, 0, 'expected non-zero exit for raw rgb/rgba colors');
    assert.match(result.stderr, /backgroundColor/);
    assert.match(result.stderr, /color/);
    assert.match(result.stderr, /borderColor/);
  });

  it('fails on fontWeight 800 and 900 in string and numeric forms', async () => {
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

    assert.notEqual(result.status, 0, 'expected non-zero exit for 800/900 fontWeight');
    const matches = result.stderr.match(/fontWeight: theme\.fontWeight 토큰\(400~700\)을 사용하세요\. 800\/900은 금지입니다\./g) ?? [];
    assert.equal(matches.length, 4, `expected 4 heavy fontWeight violations, got stderr:\n${result.stderr}`);
  });

  it('continues to fail on existing spacing, fontSize, lineHeight, scale, and font scaling violations', async () => {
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

    assert.notEqual(result.status, 0, 'expected non-zero exit for existing guardrail violations');
    assert.match(result.stderr, /padding: 공통 theme 토큰을 사용하세요\./);
    assert.match(result.stderr, /fontSize: 공통 theme 토큰을 사용하세요\./);
    assert.match(result.stderr, /lineHeight: 공통 theme 토큰을 사용하세요\./);
    assert.match(result.stderr, /화면 축소는 실제 크기·여백 토큰으로 구현하세요\./);
    assert.match(result.stderr, /기기 글자 확대를 유지하세요\./);
    assert.match(result.stderr, /글자 확대를 1배로 제한하지 마세요\./);
  });
});
