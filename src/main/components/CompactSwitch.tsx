import { Platform, Pressable, StyleSheet, Switch, type SwitchProps, View } from 'react-native';

import { theme } from '../styles/theme';

export type CompactSwitchProps = Pick<SwitchProps,
  'value' | 'disabled' | 'onValueChange' | 'style' | 'accessibilityLabel' |
  'accessibilityHint'>;

const trackColor = { false: theme.colors.borderDefault, true: theme.colors.primaryFill };

/** 하나의 접근 가능한 터치 영역 안에 네이티브 스위치를 표시한다. */
export function CompactSwitch({
  value = false,
  disabled,
  onValueChange,
  style,
  accessibilityLabel,
  accessibilityHint,
}: CompactSwitchProps) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityRole="switch"
      accessibilityState={{ checked: value, disabled: disabled ?? false }}
      disabled={disabled}
      onPress={() => onValueChange?.(!value)}
      style={[styles.target, style]}
    >
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" pointerEvents="none">
        <Switch
          accessible={false}
          disabled={disabled}
          thumbColor={value ? theme.colors.primaryInk : theme.colors.textMuted}
          trackColor={trackColor}
          value={value}
        />
      </View>
    </Pressable>
  );
}

const touch = Platform.OS === 'android' ? theme.control.touchAndroid : theme.control.touch;

const styles = StyleSheet.create({
  target: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: touch,
    minWidth: touch,
    flexShrink: 0,
  },
});
