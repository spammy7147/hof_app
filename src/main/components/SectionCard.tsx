import type { ReactNode } from 'react';
import { StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { theme } from '../styles/theme';

export type SectionCardProps = {
  title?: string;
  right?: ReactNode;
  padded?: boolean;
  children?: ReactNode;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
};

export type CardDividerProps = {
  style?: StyleProp<ViewStyle>;
};

/**
 * 단일 다크 슬레이트 표면과 저대비 hairline 외곽선으로 섹션을 감싸는 공용 카드다.
 */
export function SectionCard({
  title,
  right,
  padded = true,
  children,
  style,
  contentStyle,
  accessibilityLabel,
}: SectionCardProps) {
  const hasHeader = title != null || right != null;

  return (
    <View
      accessibilityLabel={accessibilityLabel}
      style={[styles.card, padded && styles.cardPadded, style]}
    >
      {hasHeader ? (
        <View style={[styles.header, !padded && styles.headerUnpadded]}>
          {title != null ? (
            <Text style={styles.title}>{title}</Text>
          ) : (
            <View style={styles.titleSpacer} />
          )}
          {right != null ? <View style={styles.rightSlot}>{right}</View> : null}
        </View>
      ) : null}

      {contentStyle ? <View style={contentStyle}>{children}</View> : children}
    </View>
  );
}

/**
 * 중첩 카드 테두리 없이 SectionCard 내부의 행을 구분하는 저대비 hairline 구분선이다.
 */
export function CardDivider({ style }: CardDividerProps) {
  return <View style={[styles.divider, style]} />;
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.lg,
  },
  cardPadded: {
    padding: theme.layout.cardPadding,
    gap: theme.spacing.md,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  headerUnpadded: {
    paddingHorizontal: theme.layout.cardPadding,
    paddingTop: theme.layout.cardPadding,
    paddingBottom: theme.spacing.sm,
  },
  title: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
    flexShrink: 1,
    minWidth: 0,
  },
  titleSpacer: {
    flex: 1,
  },
  rightSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    flexShrink: 0,
  },
  divider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: theme.colors.borderSubtle,
  },
});
