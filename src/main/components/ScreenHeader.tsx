import { ArrowLeft } from 'lucide-react-native';
import type { ReactNode, Ref } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { theme } from '../styles/theme';

export type ScreenHeaderProps = {
  title: string;
  subtitle?: string;
  onBack?: () => void;
  backAccessibilityLabel?: string;
  backDisabled?: boolean;
  titleRef?: Ref<Text>;
  right?: ReactNode;
  chrome?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * 화면 최상단의 뒤로가기·제목·부제·우측 액션 슬롯을 통일하는 공용 헤더다.
 */
export function ScreenHeader({
  title,
  subtitle,
  onBack,
  backAccessibilityLabel,
  backDisabled = false,
  titleRef,
  right,
  chrome = false,
  style,
}: ScreenHeaderProps) {
  return (
    <View style={[styles.container, chrome && styles.chrome, style]}>
      {onBack ? (
        <Pressable
          accessibilityLabel={backAccessibilityLabel ?? '뒤로 가기'}
          accessibilityRole="button"
          accessibilityState={{ disabled: backDisabled }}
          disabled={backDisabled}
          onPress={backDisabled ? undefined : onBack}
          style={({ pressed }) => [
            styles.backButton,
            backDisabled && styles.backButtonDisabled,
            pressed && !backDisabled && styles.backButtonPressed,
          ]}
        >
          <ArrowLeft color={theme.colors.text} size={20} strokeWidth={2} />
        </Pressable>
      ) : null}

      <View style={styles.titleGroup}>
        <Text accessible accessibilityRole="header" numberOfLines={1} ref={titleRef} style={styles.title}>
          {title}
        </Text>
        {subtitle ? (
          <Text numberOfLines={1} style={styles.subtitle}>
            {subtitle}
          </Text>
        ) : null}
      </View>

      {right != null ? <View style={styles.rightSlot}>{right}</View> : null}
    </View>
  );
}

const touch = Platform.OS === 'android' ? theme.control.touchAndroid : theme.control.touch;

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.md,
    minHeight: touch,
  },
  chrome: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingVertical: theme.spacing.xs,
    backgroundColor: theme.colors.header,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
  },
  backButton: {
    minWidth: touch,
    minHeight: touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
  },
  backButtonPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  backButtonDisabled: {
    opacity: 0.48,
  },
  titleGroup: {
    flex: 1,
    minWidth: 0,
    gap: theme.spacing.xs,
  },
  title: {
    color: theme.colors.text,
    fontSize: theme.fontSize.title,
    lineHeight: theme.lineHeight.title,
    fontWeight: theme.fontWeight.bold,
  },
  subtitle: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  rightSlot: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    flexShrink: 0,
  },
});
