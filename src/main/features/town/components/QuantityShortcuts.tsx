import { StyleSheet, View } from 'react-native';

import { PrimaryButton } from '../../../components/PrimaryButton';
import { theme } from '../../../styles/theme';

export function QuantityShortcuts({ value, max, shortcutMax = max, valid, onChange }: {
  value: number;
  max: number;
  shortcutMax?: number;
  valid: boolean;
  onChange: (value: number) => void;
}) {
  const limit = Math.min(max, shortcutMax);
  const shortcuts = [
    { label: '-1', target: Math.max(1, value - 1) },
    { label: '+1', target: Math.min(value + 1, max) },
    { label: '+10', target: Math.min(value + 10, max) },
    { label: '최대', target: limit },
    { label: '전부-1', target: limit - 1 },
  ];
  return (
    <View style={styles.shortcuts}>
      {shortcuts.map(({ label, target }) => (
        <PrimaryButton
          key={label}
          label={label}
          size="compact"
          variant="secondary"
          disabled={!Number.isSafeInteger(target) || target < 1 || target > max || (valid && target === value)}
          onPress={() => onChange(target)}
        />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  shortcuts: { flexDirection: 'row', flexWrap: 'wrap', gap: theme.control.touchGap },
});
