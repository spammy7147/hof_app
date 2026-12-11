import type { Ref } from 'react';
import { Platform, Pressable, StyleSheet, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { useRovingWebFocus } from '../platform/webAccessibility';
import { theme } from '../styles/theme';

export type SegmentedControlOption<T extends string> = {
  value: T;
  label: string;
  accessibilityLabel?: string;
  ref?: Ref<View>;
};

export type SegmentedControlProps<T extends string> = {
  options: ReadonlyArray<SegmentedControlOption<T>>;
  value: T;
  onChange: (value: T) => void;
  containerRole?: 'tablist';
  itemRole?: 'tab' | 'button';
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
};

/**
 * 다크 슬레이트 트랙과 시그널 블루 소프트 활성 인디케이터를 제공하는 공용 세그먼트 탭 바이다.
 */
export function SegmentedControl<T extends string>({
  options,
  value,
  onChange,
  containerRole,
  itemRole = 'button',
  disabled = false,
  style,
}: SegmentedControlProps<T>) {
  const keyboard = useRovingWebFocus(
    Math.max(0, options.findIndex(option => option.value === value)),
    index => onChange(options[index].value),
  );
  const isWeb = Platform.OS === 'web';
  const usePressedState = isWeb && itemRole === 'button';
  return (
    <View
      {...keyboard.groupProps}
      accessibilityRole={containerRole ?? (isWeb && itemRole === 'tab' ? 'tablist' : undefined)}
      style={[styles.track, style]}
    >
      {options.map((option, index) => {
        const active = option.value === value;

        return (
          <Pressable
            {...keyboard.itemProps(index, itemRole, disabled)}
            accessibilityLabel={option.accessibilityLabel}
            accessibilityRole={itemRole}
            accessibilityState={{ selected: usePressedState ? undefined : active, disabled }}
            aria-pressed={usePressedState ? active : undefined}
            aria-selected={isWeb && itemRole === 'tab' ? active : undefined}
            disabled={disabled}
            key={option.value}
            onPress={() => {
              if (!disabled) onChange(option.value);
            }}
            ref={option.ref}
            style={({ pressed }) => [
              styles.item,
              active && styles.activeItem,
              disabled && styles.disabledItem,
              pressed && !disabled && (active ? styles.activeItemPressed : styles.inactiveItemPressed),
            ]}
          >
            <Text numberOfLines={1} style={[styles.label, active && styles.activeLabel]}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const touch = Platform.OS === 'android' ? theme.control.touchAndroid : theme.control.touch;

const styles = StyleSheet.create({
  track: {
    flexDirection: 'row',
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.header,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    padding: theme.spacing.xs,
  },
  item: {
    flex: 1,
    minHeight: touch,
    minWidth: touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: theme.radius.sm,
    borderWidth: 1,
    borderColor: 'transparent',
    paddingHorizontal: theme.spacing.sm,
  },
  activeItem: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
  },
  inactiveItemPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  activeItemPressed: {
    opacity: 0.85,
  },
  disabledItem: {
    opacity: 0.48,
  },
  label: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  activeLabel: {
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
});
