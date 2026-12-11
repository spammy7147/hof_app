import { createContext, useContext, useId, useState, type AriaAttributes, type ReactNode, type Ref } from 'react';
import {
  Platform,
  StyleSheet,
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type ViewStyle,
} from 'react-native';

import { shouldIgnoreImeSubmit } from '../platform/imeSubmit';
import { theme } from '../styles/theme';

export type FormFieldProps = {
  label: string;
  hint?: string;
  error?: string | null;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
};

export type ThemedTextInputProps = TextInputProps & Pick<AriaAttributes, 'aria-describedby' | 'aria-invalid'> & {
  error?: boolean;
  ref?: Ref<TextInput>;
};

const FieldAccessibility = createContext<{
  label: string;
  labelId: string;
  describedBy?: string;
  invalid: boolean;
} | null>(null);

/**
 * 상시 보이는 상단 라벨·힌트·인라인 오류 메시지를 묶는 공용 폼 필드 래퍼다.
 */
export function FormField({ label, hint, error, children, style }: FormFieldProps) {
  const id = useId();
  const labelId = `${id}-label`;
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [hint && hintId, error && errorId].filter(Boolean).join(' ') || undefined;
  return (
    <View style={[styles.field, style]}>
      <Text nativeID={labelId} style={styles.label}>{label}</Text>
      <FieldAccessibility value={{ label, labelId, describedBy, invalid: Boolean(error) }}>
        {children}
      </FieldAccessibility>
      {hint ? <Text nativeID={hintId} style={styles.hint}>{hint}</Text> : null}
      {error ? (
        <Text nativeID={errorId} accessibilityRole="alert" accessibilityLiveRegion="polite" style={styles.error}>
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
  onSubmitEditing,
  placeholderTextColor,
  accessibilityLabel,
  'aria-describedby': inputDescription,
  'aria-invalid': inputInvalid,
  style,
  ref,
  ...rest
}: ThemedTextInputProps) {
  const [focused, setFocused] = useState(false);
  const field = useContext(FieldAccessibility);
  const invalid = error || field?.invalid;
  const webAccessibility = Platform.OS === 'web' ? {
    'aria-labelledby': field?.labelId,
    'aria-describedby': [field?.describedBy, inputDescription].filter(Boolean).join(' ') || undefined,
    'aria-invalid': invalid || inputInvalid,
  } : {};

  return (
    <TextInput
      {...webAccessibility}
      {...rest}
      accessibilityLabel={accessibilityLabel ?? field?.label}
      accessibilityLabelledBy={rest.accessibilityLabelledBy ?? (Platform.OS === 'android' ? field?.labelId : undefined)}
      editable={editable}
      onBlur={(event) => {
        setFocused(false);
        onBlur?.(event);
      }}
      onFocus={(event) => {
        setFocused(true);
        onFocus?.(event);
      }}
      onSubmitEditing={onSubmitEditing && ((event) => {
        if (!shouldIgnoreImeSubmit(event)) onSubmitEditing(event);
      })}
      placeholderTextColor={placeholderTextColor ?? theme.colors.textMuted}
      ref={ref}
      style={[
        styles.input,
        focused && styles.inputFocused,
        invalid && styles.inputError,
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
