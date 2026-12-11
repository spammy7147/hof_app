import { useRef } from 'react';
import { Platform, Pressable, ScrollView, StyleSheet, Text } from 'react-native';

import type { TownMenu, TownMenuId } from '../../../domain/townMenus';
import { useRovingWebFocus } from '../../../platform/webAccessibility';
import { theme } from '../../../styles/theme';

export function TownQuickSwitch({ menus, selectedId, disabled = false, onSelect }: {
  menus: TownMenu[];
  selectedId: TownMenuId;
  disabled?: boolean;
  onSelect: (id: TownMenuId) => void;
}) {
  const scrollRef = useRef<ScrollView>(null);
  const keyboard = useRovingWebFocus(menus.findIndex(({ id }) => id === selectedId), (index) => {
    if (!disabled && menus[index].id !== selectedId) onSelect(menus[index].id);
  });
  return <ScrollView
    {...keyboard.groupProps}
    accessibilityLabel="연관 시설"
    accessibilityRole="tablist"
    horizontal
    ref={scrollRef}
    style={styles.scroller}
    contentContainerStyle={styles.content}
  >
    {menus.map((menu, index) => {
      const selected = menu.id === selectedId;
      return <Pressable
        {...keyboard.itemProps(index, 'tab', disabled)}
        key={menu.id}
        accessibilityRole="tab"
        aria-selected={Platform.OS === 'web' ? selected : undefined}
        accessibilityState={{ selected, disabled }}
        disabled={disabled}
        onLayout={selected ? (event) => scrollRef.current?.scrollTo({ x: event.nativeEvent.layout.x, animated: false }) : undefined}
        onPress={() => { if (!selected) onSelect(menu.id); }}
        style={[styles.chip, selected && styles.selected]}
      >
        <Text style={[styles.label, selected && styles.selectedLabel]}>{menu.label}</Text>
      </Pressable>;
    })}
  </ScrollView>;
}

const styles = StyleSheet.create({
  scroller: { flexGrow: 0 },
  content: { gap: theme.control.touchGap, paddingHorizontal: theme.layout.screenPadding },
  chip: {
    justifyContent: 'center',
    minHeight: theme.control.touchTarget,
    paddingHorizontal: theme.spacing.lg,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.surfaceAlt,
  },
  selected: { backgroundColor: theme.colors.primarySoft },
  label: { color: theme.colors.text, fontSize: theme.fontSize.body, lineHeight: theme.lineHeight.body },
  selectedLabel: { color: theme.colors.primary, fontWeight: theme.fontWeight.semibold },
});
