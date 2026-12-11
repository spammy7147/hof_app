import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, it } from 'node:test';

import { theme } from '../../main/styles/theme';

describe('옵시디언 길드 레저 디자인 토큰', () => {
  it('4단계 표면·저대비 헤어라인 경계·4단계 텍스트·단일 오버레이·HTML 문서 배경 토큰을 제공한다', () => {
    assert.equal(theme.colors.background, '#0B0D11');
    assert.equal(theme.colors.header, '#11141A');
    assert.equal(theme.colors.surface, '#161A22');
    assert.equal(theme.colors.surfaceAlt, '#1E242F');
    assert.equal(theme.colors.surfacePressed, '#262D3B');

    assert.equal(theme.colors.borderSubtle, 'rgba(255, 255, 255, 0.08)');
    assert.equal(theme.colors.border, 'rgba(255, 255, 255, 0.08)');
    assert.equal(theme.colors.borderDefault, 'rgba(255, 255, 255, 0.13)');
    assert.equal(theme.colors.borderStrong, 'rgba(255, 255, 255, 0.22)');

    assert.equal(theme.colors.text, '#F2F4F8');
    assert.equal(theme.colors.textSecondary, '#C4CBD6');
    assert.equal(theme.colors.textMuted, '#8E97A6');
    assert.equal(theme.colors.textDisabled, '#5D6573');

    assert.equal(theme.colors.overlay, 'rgba(5, 7, 10, 0.72)');
    assert.equal(theme.colors.webDocumentBg, '#FFFFFF');
  });

  it('길드 골드 단일 액센트와 시맨틱 상태 토큰을 제공하며 레거시 별칭과 네온 색상을 제거한다', () => {
    assert.equal(theme.colors.primary, '#E5B55C');
    assert.equal(theme.colors.primaryPressed, '#CFA047');
    assert.equal(theme.colors.primaryInk, '#12100B');
    assert.equal(theme.colors.primarySoft, 'rgba(229, 181, 92, 0.14)');
    assert.equal(theme.colors.primaryBorder, 'rgba(229, 181, 92, 0.38)');

    assert.equal(theme.colors.success, '#5CCB98');
    assert.equal(theme.colors.successSoft, 'rgba(92, 203, 152, 0.13)');
    assert.equal(theme.colors.warning, '#E89B4C');
    assert.equal(theme.colors.warningSoft, 'rgba(232, 155, 76, 0.14)');
    assert.equal(theme.colors.danger, '#EF7272');
    assert.equal(theme.colors.dangerSoft, 'rgba(239, 114, 114, 0.14)');
    assert.equal(theme.colors.info, '#7BA4F0');
    assert.equal(theme.colors.infoSoft, 'rgba(123, 164, 240, 0.13)');

    const colorKeys = Object.keys(theme.colors);
    for (const legacyKey of ['accentGreen', 'statusGreen', 'accentAmber', 'accentAmberDark', 'accentBlue', 'buttonText']) {
      assert.equal(colorKeys.includes(legacyKey), false, `레거시 색상 별칭 ${legacyKey}가 남아 있습니다.`);
    }

    const colorValues = Object.values(theme.colors).map((value) => value.toLowerCase());
    assert.equal(colorValues.includes('#7dff7b'), false);
  });

  it('4단계 글자 굵기(400~700)만 허용하고 800·900을 제외한다', () => {
    assert.deepEqual(theme.fontWeight, {
      regular: '400',
      medium: '500',
      semibold: '600',
      bold: '700',
    });

    const weights = Object.values(theme.fontWeight) as string[];
    assert.equal(weights.includes('800'), false);
    assert.equal(weights.includes('900'), false);
  });

  it('최대 밀도 하한선과 게슈탈트 여백·반경 계층을 유지한다', () => {
    assert.deepEqual(theme.spacing, {
      hairline: 1,
      xs: 2,
      sm: 4,
      md: 6,
      lg: 8,
      xl: 10,
      xxl: 14,
    });

    assert.deepEqual(theme.layout, {
      screenPadding: 6,
      cardPadding: 8,
      sectionGap: 10,
      rowGap: 4,
    });
    assert.equal(theme.layout.screenPadding, 6);
    assert.ok(theme.layout.sectionGap > theme.layout.cardPadding);
    assert.ok(theme.layout.cardPadding > theme.layout.rowGap);

    assert.deepEqual(theme.fontSize, {
      micro: 10,
      small: 10,
      caption: 11,
      body: 12,
      section: 14,
      title: 16,
      display: 22,
    });
    assert.ok(theme.fontSize.micro >= 10);

    assert.deepEqual(theme.lineHeight, {
      compact: 14,
      caption: 15,
      body: 16,
      section: 18,
      title: 20,
      display: 26,
    });

    assert.ok(theme.control.touch >= 44);
    assert.ok(theme.control.denseRow >= 44);
    assert.ok(theme.control.input >= 48);
    assert.ok(theme.control.primary >= 48);

    assert.deepEqual(theme.radius, {
      sm: 6,
      md: 8,
      lg: 12,
      pill: 9999,
    });
  });
});

describe('다크 OS 외관 설정', () => {
  it('app.json의 expo.userInterfaceStyle을 dark로 지정한다', () => {
    const appJsonPath = path.resolve(__dirname, '../../../app.json');
    const manifest = JSON.parse(readFileSync(appJsonPath, 'utf8')) as {
      expo?: { userInterfaceStyle?: string };
    };

    assert.equal(manifest.expo?.userInterfaceStyle, 'dark');
  });
});
