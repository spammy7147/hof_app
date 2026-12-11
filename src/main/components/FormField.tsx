import { useState, type ReactNode, type Ref } from 'react';
import {
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { theme } from '../styles/theme';

export type FormFieldProps = {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

export type ThemedTextInputProps = TextInputProps & {
  error?: boolean;
  ref?: Ref<TextInput>;
};

/**
 * 상시 보이는 상단 라벨·힌트·인라인 오류 메시지를 묶는 공용 폼 필드 래퍼다.
 */
export function FormField({ label, hint, error, children, style }: FormFieldProps) {
  return (
    <View style={[styles.field, style]}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}
      {error ? (
        <Text accessibilityRole="alert" style={styles.error}>
          {error}
        </Text>
      ) : null}
    </View>
  );
}

/**
 * 최대 밀도 입력 높이(48pt)와 포커스 블루 테두리를 제공하는 공용 텍스트 입력 컴포넌트다.
 */
export function ThemedTextInput({
  error = false,
  editable = true,
  onFocus,
  onBlur,
  placeholderTextColor,
  style,
  ref,
  ...rest
}: ThemedTextInputProps) {
  const [focused, setFocused] = useState(false);

  return (
    <TextInput
      {...rest}
      editable={editable}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      placeholderTextColor={placeholderTextColor ?? theme.colors.textMuted}
      ref={ref}
      style={[
        styles.input,
        focused && styles.inputFocused,
        error && styles.inputError,
        !editable && styles.inputDisabled,
        style,
      ]}
    />
  );
}

const styles = StyleSheet.create({
  field: {
    gap: theme.spacing.sm,
  },
  label: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  hint: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  error: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  input: {
    minHeight: theme.control.input,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.md,
  },
  inputFocused: {
    borderColor: theme.colors.primaryBorder,
  },
  inputError: {
    borderColor: theme.colors.danger,
  },
  inputDisabled: {
    opacity: 0.6,
  },
});
