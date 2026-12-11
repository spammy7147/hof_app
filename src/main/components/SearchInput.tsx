import { Search, X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import {
  Platform, Pressable, StyleSheet, TextInput, View, type StyleProp, type ViewStyle,
} from 'react-native';

import { theme } from '../styles/theme';

const SEARCH_DEBOUNCE_MS = 150;

export function useDebouncedSearch() {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('');

  useEffect(() => {
    if (!query.trim()) return;
    const timer = setTimeout(() => setFilter(query), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const changeQuery = useCallback((value: string) => {
    setQuery(value);
    if (!value.trim()) setFilter('');
  }, []);

  return { query, filter, changeQuery };
}

type SearchInputProps = {
  accessibilityLabel: string;
  autoFocus?: boolean;
  onChangeText: (value: string) => void;
  placeholder: string;
  ref?: RefObject<TextInput | null>;
  style?: StyleProp<ViewStyle>;
  value: string;
};

export function SearchInput({ accessibilityLabel, autoFocus, onChangeText, placeholder, ref, style, value }: SearchInputProps) {
  const [focused, setFocused] = useState(false);
  const localRef = useRef<TextInput>(null);
  const inputRef = ref ?? localRef;
  return (
    <View style={[styles.field, focused && styles.focused, style]}>
      <Search aria-hidden color={theme.colors.textMuted} size={16} strokeWidth={1.75} />
      <TextInput
        accessibilityLabel={accessibilityLabel}
        autoCapitalize="none"
        autoCorrect={false}
        autoFocus={autoFocus}
        onBlur={() => setFocused(false)}
        onChangeText={onChangeText}
        onFocus={() => setFocused(true)}
        placeholder={placeholder}
        placeholderTextColor={theme.colors.textMuted}
        ref={inputRef}
        returnKeyType="search"
        style={styles.input}
        value={value}
      />
      {value.length > 0 ? (
        <Pressable
          accessibilityLabel="검색어 지우기"
          accessibilityRole="button"
          onPress={() => {
            onChangeText('');
            if (Platform.OS === 'web') inputRef.current?.focus();
          }}
          style={({ pressed }) => [styles.clearButton, pressed && styles.pressed]}
        >
          <X color={theme.colors.textMuted} size={16} strokeWidth={2} />
        </Pressable>
      ) : null}
    </View>
  );
}


const styles = StyleSheet.create({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    paddingStart: theme.spacing.lg,
  },
  focused: {
    borderColor: theme.colors.primaryBorder,
  },
  input: {
    flex: 1,
    minWidth: 0,
    minHeight: theme.control.input,
    paddingEnd: theme.spacing.lg,
    paddingVertical: theme.spacing.sm,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  clearButton: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
    borderRadius: theme.radius.md,
  },
  pressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
});
