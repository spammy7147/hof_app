import { useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, StyleSheet, Text, View } from 'react-native';

import { FormField, ThemedTextInput } from '../components/FormField';
import { PrimaryButton } from '../components/PrimaryButton';
import { SectionCard } from '../components/SectionCard';
import { scrollFocusedInputIntoView } from '../components/keyboardAwareScroll';
import { theme } from '../styles/theme';

type LoginScreenProps = {
  errorMessage: string | null;
  isSubmitting: boolean;
  onSubmit: (loginId: string, password: string) => Promise<void>;
};

/**
 * HOF 계정으로 로그인하는 첫 화면이다.
 */
export function LoginScreen({ errorMessage, isSubmitting, onSubmit }: LoginScreenProps) {
  const [loginId, setLoginId] = useState('');
  const [password, setPassword] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const scrollRef = useRef<ScrollView>(null);

  /**
   * 입력값을 검증한 뒤 부모 App의 로그인 흐름으로 넘긴다.
   */
  async function handleSubmit() {
    const trimmedLoginId = loginId.trim();
    if (!trimmedLoginId || !password) {
      setLocalError('아이디와 비밀번호를 입력하세요.');
      return;
    }

    setLocalError(null);
    await onSubmit(trimmedLoginId, password).catch(() => {
      // The parent owns the visible backend error message.
    });
  }

  const visibleError = localError ?? errorMessage;

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.keyboard}
    >
      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.container}
        keyboardDismissMode="interactive"
        keyboardShouldPersistTaps="handled"
        onFocus={(event) => scrollFocusedInputIntoView(scrollRef.current, event.nativeEvent.target)}
        ref={scrollRef}
      >
        <SectionCard style={styles.card}>
          <View style={styles.header}>
            <View style={styles.brandBadge}>
              <View style={styles.brandDot} />
              <Text style={styles.brandBadgeText}>GUILD LEDGER</Text>
            </View>
            <Text accessibilityRole="header" style={styles.appName}>
              Spammy HOF
            </Text>
            <Text style={styles.subtitle}>HOF 계정을 확인하고 안전하게 연결합니다.</Text>
          </View>

          <View style={styles.form}>
            <FormField label="HOF ID">
              <ThemedTextInput
                accessibilityLabel="HOF ID"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isSubmitting}
                error={Boolean(visibleError) && !loginId.trim()}
                onChangeText={(value) => {
                  setLoginId(value);
                  if (localError) setLocalError(null);
                }}
                placeholder="HOF ID"
                returnKeyType="next"
                value={loginId}
              />
            </FormField>

            <FormField label="비밀번호">
              <ThemedTextInput
                accessibilityLabel="비밀번호"
                autoCapitalize="none"
                autoCorrect={false}
                editable={!isSubmitting}
                error={Boolean(visibleError) && !password}
                onChangeText={(value) => {
                  setPassword(value);
                  if (localError) setLocalError(null);
                }}
                onSubmitEditing={() => {
                  void handleSubmit();
                }}
                placeholder="비밀번호"
                returnKeyType="done"
                secureTextEntry
                value={password}
              />
            </FormField>

            {visibleError ? (
              <Text accessibilityRole="alert" style={styles.error}>
                {visibleError}
              </Text>
            ) : null}

            <PrimaryButton
              label="로그인"
              loading={isSubmitting}
              onPress={() => {
                void handleSubmit();
              }}
              style={styles.submitButton}
            />
          </View>
        </SectionCard>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  keyboard: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  container: {
    flexGrow: 1,
    justifyContent: 'center',
    padding: theme.spacing.xl,
  },
  card: {
    maxWidth: 420,
    width: '100%',
    alignSelf: 'center',
    padding: theme.spacing.xxl,
    gap: theme.spacing.xxl,
    borderRadius: theme.radius.lg,
    borderColor: theme.colors.borderDefault,
  },
  header: {
    gap: theme.spacing.sm,
  },
  brandBadge: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: theme.spacing.sm,
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
    borderWidth: 1,
    borderRadius: theme.radius.pill,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
  },
  brandDot: {
    width: 6,
    height: 6,
    borderRadius: theme.radius.pill,
    backgroundColor: theme.colors.primary,
  },
  brandBadgeText: {
    color: theme.colors.primary,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.semibold,
  },
  appName: {
    color: theme.colors.text,
    fontSize: theme.fontSize.display,
    lineHeight: theme.lineHeight.display,
    fontWeight: theme.fontWeight.bold,
  },
  subtitle: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  form: {
    gap: theme.spacing.lg,
  },
  error: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  submitButton: {
    marginTop: theme.spacing.xs,
  },
});
