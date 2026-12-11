import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type TextStyle,
  type ViewStyle,
} from 'react-native';

import { theme } from '../styles/theme';

export type PrimaryButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'dangerSolid';
export type PrimaryButtonSize = 'default' | 'compact';

export type PrimaryButtonProps = {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  loading?: boolean;
  variant?: PrimaryButtonVariant;
  size?: PrimaryButtonSize;
  icon?: ReactNode;
  accessibilityLabel?: string;
  accessibilityHint?: string;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
};

const INDICATOR_COLORS: Record<PrimaryButtonVariant, string> = {
  primary: theme.colors.primaryInk,
  secondary: theme.colors.text,
  ghost: theme.colors.textSecondary,
  danger: theme.colors.danger,
  dangerSolid: theme.colors.primaryInk,
};

/**
 * 앱 전반에서 사용하는 공용 버튼 컴포넌트다.
 */
export function PrimaryButton({
  label,
  onPress,
  disabled = false,
  loading = false,
  variant = 'primary',
  size = 'default',
  icon,
  accessibilityLabel,
  accessibilityHint,
  style,
  textStyle,
}: PrimaryButtonProps) {
  const isDisabled = disabled || loading;
  const indicatorColor = INDICATOR_COLORS[variant];

  return (
    <Pressable
      accessibilityHint={accessibilityHint}
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityRole="button"
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={isDisabled ? undefined : onPress}
      style={({ pressed }) => [
        styles.button,
        size === 'compact' ? styles.sizeCompact : styles.sizeDefault,
        variantContainerStyles[variant],
        isDisabled && styles.disabled,
        pressed && !isDisabled && variantPressedStyles[variant],
        style,
      ]}
    >
      <View
        accessibilityElementsHidden={loading}
        importantForAccessibility={loading ? 'no-hide-descendants' : 'auto'}
        style={[styles.content, loading && styles.contentHidden]}
      >
        {icon != null ? <View style={styles.iconSlot}>{icon}</View> : null}
        <Text style={[styles.label, variantLabelStyles[variant], textStyle]}>{label}</Text>
      </View>
      {loading ? (
        <View style={styles.loadingOverlay}>
          <ActivityIndicator color={indicatorColor} size="small" />
        </View>
      ) : null}
    </Pressable>
  );
}


const styles = StyleSheet.create({
  button: {
    borderRadius: theme.radius.md,
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: theme.control.touchTarget,
  },
  sizeDefault: {
    minHeight: theme.control.primary,
    paddingHorizontal: theme.spacing.xl,
    paddingVertical: theme.spacing.md,
  },
  sizeCompact: {
    minHeight: theme.control.touchTarget,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
  },
  contentHidden: {
    opacity: 0,
  },
  iconSlot: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  loadingOverlay: {
    pointerEvents: 'none',
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  disabled: {
    opacity: 0.48,
  },
  label: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
});

const variantContainerStyles = StyleSheet.create({
  primary: {
    backgroundColor: theme.colors.primaryFill,
  },
  secondary: {
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderSubtle,
    borderWidth: 1,
  },
  ghost: {
    backgroundColor: 'transparent',
  },
  danger: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.borderSubtle,
    borderWidth: 1,
  },
  dangerSolid: {
    backgroundColor: theme.colors.dangerFill,
  },
});

const variantPressedStyles = StyleSheet.create({
  primary: {
    backgroundColor: theme.colors.primaryPressed,
  },
  secondary: {
    backgroundColor: theme.colors.surfacePressed,
  },
  ghost: {
    backgroundColor: theme.colors.surfacePressed,
  },
  danger: {
    backgroundColor: theme.colors.surfacePressed,
  },
  dangerSolid: {
    opacity: 0.85,
  },
});

const variantLabelStyles = StyleSheet.create({
  primary: {
    color: theme.colors.primaryInk,
  },
  secondary: {
    color: theme.colors.text,
  },
  ghost: {
    color: theme.colors.textSecondary,
  },
  danger: {
    color: theme.colors.danger,
  },
  dangerSolid: {
    color: theme.colors.primaryInk,
  },
});
