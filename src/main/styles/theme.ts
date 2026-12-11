import { Platform } from 'react-native';

const standardTouch = 44;
const android = Platform.OS === 'android';

/** Standard Dark Operations Hub (Slate Pulse) 디자인 토큰 및 최대 밀도 기준. 화면별 색상·글자·여백·반경·조작 높이는 이 토큰을 사용한다. */
export const theme = {
  colors: {
    // Cool dark-slate 4-tier surface ladder + pressed state
    background: '#0F131A',
    header: '#141923',
    surface: '#181E28',
    surfaceAlt: '#1F2633',
    surfacePressed: '#283142',

    // Low-contrast hairline borders
    borderSubtle: 'rgba(255, 255, 255, 0.08)',
    border: 'rgba(255, 255, 255, 0.08)',
    borderDefault: 'rgba(255, 255, 255, 0.14)',
    borderStrong: 'rgba(255, 255, 255, 0.22)',

    // 4-tier text luminance hierarchy (WCAG AA on all dark surfaces)
    text: '#F3F4F6',
    textSecondary: '#CBD5E1',
    textMuted: '#94A3B8',
    textDisabled: '#64748B',

    // Signal Blue primary accent (text/icon on dark vs solid CTA fill)
    primary: '#60A5FA',
    primaryFill: '#2563EB',
    primaryPressed: '#1D4ED8',
    primaryInk: '#FFFFFF',
    primarySoft: 'rgba(59, 130, 246, 0.16)',
    primaryBorder: 'rgba(96, 165, 250, 0.40)',

    // Semantic status + soft background tints
    success: '#34D399',
    successSoft: 'rgba(52, 211, 153, 0.14)',
    warning: '#FBBF24',
    warningSoft: 'rgba(251, 191, 36, 0.14)',
    warningBorder: 'rgba(251, 191, 36, 0.30)',
    danger: '#F87171',
    dangerFill: '#DC2626',
    dangerSoft: 'rgba(248, 113, 113, 0.14)',
    info: '#60A5FA',
    infoSoft: 'rgba(96, 165, 250, 0.14)',

    // Single modal/sheet overlay scrim
    overlay: 'rgba(5, 8, 14, 0.72)',

    // Raw HOF HTML document surface
    webDocumentBg: '#FFFFFF',
  },
  spacing: {
    hairline: 1,
    xs: 2,
    sm: 4,
    md: 6,
    lg: 8,
    xl: 10,
    xxl: 14,
  },
  fontSize: {
    micro: 10,
    small: 10,
    caption: 11,
    body: 12,
    section: 14,
    title: 16,
    display: 22,
  },
  fontWeight: {
    regular: '400',
    medium: '500',
    semibold: '600',
    bold: '700',
  },
  lineHeight: {
    compact: 14,
    caption: 15,
    body: 16,
    section: 18,
    title: 20,
    display: 26,
  },
  control: {
    touch: standardTouch,
    touchTarget: android ? 48 : standardTouch,
    touchGap: android ? 8 : 4,
    denseRow: 46,
    input: 48,
    primary: 48,
  },
  layout: {
    screenPadding: 6,
    cardPadding: 8,
    sectionGap: 10,
    rowGap: 4,
  },
  icon: {
    decoration: 24,
    avatar: 26,
    preset: 28,
  },
  radius: {
    sm: 6,
    md: 8,
    lg: 12,
    pill: 9999,
  },
} as const;
