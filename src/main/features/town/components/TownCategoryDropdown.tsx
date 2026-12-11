import { ChevronDown } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';

import { AppModal } from '../../../components/AppModal';
import { PrimaryButton } from '../../../components/PrimaryButton';
import { theme } from '../../../styles/theme';

export function TownCategoryDropdown({
  data,
  disabled,
  onSelect,
  triggerLabel,
}: {
  data: { categories: Array<{ id: string; label: string; current: boolean }>; currentCategoryId: string | null };
  disabled: boolean;
  onSelect: (id: string) => void;
  triggerLabel: string;
}) {
  const [open, setOpen] = useState(false);
  const selected = data.categories.find((category) => category.id === data.currentCategoryId)
    ?? data.categories.find((category) => category.current)
    ?? null;
  const close = () => setOpen(false);
  return (
    <View style={styles.materialField}>
      <Text style={styles.label}>종류</Text>
      <Pressable
        accessibilityLabel={triggerLabel}
        accessibilityRole="button"
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [styles.dropdown, disabled && styles.disabled, pressed && styles.pressed]}
      >
        <Text numberOfLines={1} style={[styles.dropdownText, !selected && styles.dropdownPlaceholder]}>
          {selected?.label ?? '종류를 선택하세요'}
        </Text>
        <ChevronDown color={theme.colors.textMuted} size={16} strokeWidth={1.75} />
      </Pressable>
      <AppModal
        visible={open}
        onClose={close}
        presentation="sheet"
        title={triggerLabel}
        cardStyle={styles.sheetCard}
        footer={(
          <PrimaryButton
            label="닫기"
            accessibilityLabel={`${triggerLabel} 닫기`}
            variant="secondary"
            size="compact"
            onPress={close}
          />
        )}
      >
        <ScrollView accessibilityRole="radiogroup" keyboardShouldPersistTaps="handled" style={styles.materialOptions}>
          {data.categories.map((category) => (
            <CategoryOption
              key={category.id}
              checked={category.id === selected?.id}
              label={category.label}
              disabled={disabled}
              onPress={() => {
                if (disabled) return;
                close();
                if (category.id !== selected?.id) onSelect(category.id);
              }}
            />
          ))}
        </ScrollView>
      </AppModal>
    </View>
  );
}

function CategoryOption({
  checked,
  label,
  accessibilityLabel = `${label} 분류`,
  disabled,
  onPress,
}: {
  checked: boolean;
  label: string;
  accessibilityLabel?: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole="radio"
      accessibilityState={{ checked, disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.materialOption, checked && styles.materialOptionSelected]}
    >
      <View style={[styles.radio, checked && styles.radioSelected]}>
        {checked ? <View style={styles.radioDot} /> : null}
      </View>
      <Text style={[styles.optionLabel, checked && styles.optionLabelSelected]}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  label: {
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    color: theme.colors.textMuted,
    fontWeight: theme.fontWeight.medium,
  },
  disabled: { opacity: 0.45 },
  pressed: { backgroundColor: theme.colors.surfacePressed },
  materialField: { gap: theme.spacing.xs },
  dropdown: {
    alignItems: 'center',
    backgroundColor: theme.colors.surfaceAlt,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: theme.spacing.sm,
    minHeight: theme.control.denseRow,
    minWidth: theme.control.touch,
    paddingHorizontal: theme.spacing.lg,
  },
  dropdownText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    flex: 1,
    minWidth: 0,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.medium,
  },
  dropdownPlaceholder: { color: theme.colors.textMuted },
  sheetCard: { maxHeight: '72%' },
  materialOptions: { maxHeight: 280 },
  materialOption: {
    alignItems: 'center',
    borderBottomColor: theme.colors.borderSubtle,
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: theme.spacing.md,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.sm,
  },
  materialOptionSelected: { backgroundColor: theme.colors.primarySoft },
  optionLabel: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    flex: 1,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.medium,
  },
  optionLabelSelected: {
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
  radio: {
    alignItems: 'center',
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.pill,
    borderWidth: 2,
    height: 18,
    justifyContent: 'center',
    width: 18,
  },
  radioSelected: { borderColor: theme.colors.primary },
  radioDot: { backgroundColor: theme.colors.primary, borderRadius: theme.radius.pill, height: 8, width: 8 },
});
