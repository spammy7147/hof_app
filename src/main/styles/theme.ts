/** Obsidian Guild Ledger 디자인 토큰 및 최대 밀도(D) 기준. 화면별 색상·글자·여백·반경·조작 높이는 이 토큰을 사용한다. */
export const theme = {
  colors: {
    // Obsidian 4-tier surface ladder + pressed state
    background: '#0B0D11',
    header: '#11141A',
    surface: '#161A22',
    surfaceAlt: '#1E242F',
    surfacePressed: '#262D3B',

    // Low-contrast hairline borders
    borderSubtle: 'rgba(255, 255, 255, 0.08)',
    border: 'rgba(255, 255, 255, 0.08)',
    borderDefault: 'rgba(255, 255, 255, 0.13)',
    borderStrong: 'rgba(255, 255, 255, 0.22)',

    // 4-tier text luminance hierarchy
    text: '#F2F4F8',
    textSecondary: '#C4CBD6',
    textMuted: '#8E97A6',
    textDisabled: '#5D6573',

    // Single primary accent (Guild Gold)
    primary: '#E5B55C',
    primaryPressed: '#CFA047',
    primaryInk: '#12100B',
    primarySoft: 'rgba(229, 181, 92, 0.14)',
    primaryBorder: 'rgba(229, 181, 92, 0.38)',

    // Semantic status + soft background tints
    success: '#5CCB98',
    successSoft: 'rgba(92, 203, 152, 0.13)',
    warning: '#E89B4C',
    warningSoft: 'rgba(232, 155, 76, 0.14)',
    danger: '#EF7272',
    dangerSoft: 'rgba(239, 114, 114, 0.14)',
    info: '#7BA4F0',
    infoSoft: 'rgba(123, 164, 240, 0.13)',

    // Single modal/sheet overlay scrim
    overlay: 'rgba(5, 7, 10, 0.72)',

    // Expand-phase compatibility aliases (retained until screen migration completes)
    accentGreen: '#5CCB98',
    accentBlue: '#7BA4F0',
    accentAmber: '#E5B55C',
    accentAmberDark: 'rgba(229, 181, 92, 0.38)',
    statusGreen: '#5CCB98',
    buttonText: '#12100B',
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
    touch: 44,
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
