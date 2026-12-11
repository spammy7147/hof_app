import { Image, type ImageSource } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';

import { theme } from '../styles/theme';
import type { CaptchaChallengeResponse } from '../types/api';
import { AppModal } from './AppModal';
import { ThemedTextInput } from './FormField';
import { PrimaryButton } from './PrimaryButton';

type CaptchaChallengeModalProps = {
  visible: boolean;
  captcha: CaptchaChallengeResponse | null;
  imageSource: ImageSource | null;
  isLoading: boolean;
  isSubmitting: boolean;
  isAutoSolving: boolean;
  message: string | null;
  errorMessage: string | null;
  onRefresh: () => void;
  onAutoRetry: () => void;
  onSubmit: (answer: string) => boolean | void | Promise<boolean | void>;
  onRequestClose?: () => void;
  blocking?: boolean;
};

/**
 * 전역 캡차 입력 모달이다.
 *
 * 전투 중 캡차가 감지되면 어떤 화면에 있든 이 모달을 최우선으로 띄워 사용자가 인증을 완료하게 한다.
 */
export function CaptchaChallengeModal({
  visible,
  captcha,
  imageSource,
  isLoading,
  isSubmitting,
  isAutoSolving,
  message,
  errorMessage,
  onRefresh,
  onAutoRetry,
  onSubmit,
  onRequestClose,
  blocking = false,
}: CaptchaChallengeModalProps) {
  const [answer, setAnswer] = useState('');
  const [imageErrorMessage, setImageErrorMessage] = useState<string | null>(null);
  const trimmedAnswer = answer.trim();

  /**
   * 새 캡차가 열릴 때 이전 입력값을 지워서 다른 캡차 답이 섞이지 않게 한다.
   */
  useEffect(() => {
    if (!visible) {
      setAnswer('');
      setImageErrorMessage(null);
      return;
    }

    setAnswer('');
    setImageErrorMessage(null);
  }, [captcha?.id, captcha?.preparationVersion, visible]);

  const handleImageError = useCallback(() => {
    setImageErrorMessage('캡차 이미지를 불러오지 못했습니다. 새로고침해 주세요.');
  }, []);

  /**
   * 모달 닫기 요청을 처리한다. blocking 모드에서는 부모가 닫기 거부 메시지를 표시한다.
   */
  const requestClose = useCallback(() => {
    onRequestClose?.();
  }, [onRequestClose]);

  /**
   * 입력값을 부모 컴포넌트로 전달하고, 성공/재시도 여부에 따라 입력칸을 비운다.
   */
  const submit = useCallback(async () => {
    if (!trimmedAnswer || isSubmitting) return;

    const shouldClearAnswer = await onSubmit(trimmedAnswer);
    if (shouldClearAnswer !== false) {
      setAnswer('');
    }
  }, [isSubmitting, onSubmit, trimmedAnswer]);

  const fallbackMessage = '대기 중인 캡차가 없습니다.';

  return (
    <AppModal
      accessibilityLabel="캡차 입력"
      animationType="fade"
      backdropDismissible={!blocking}
      cardStyle={styles.modalCard}
      footer={
        !isLoading && captcha ? (
          <View style={styles.actionRow}>
            <PrimaryButton
              disabled={isAutoSolving}
              label="새로고침"
              loading={isLoading}
              onPress={onRefresh}
              size="compact"
              style={styles.actionButton}
              variant="secondary"
            />
            <PrimaryButton
              disabled={trimmedAnswer.length === 0 || isAutoSolving}
              label="제출"
              loading={isSubmitting}
              onPress={() => {
                void submit();
              }}
              size="compact"
              style={styles.actionButton}
            />
          </View>
        ) : !isLoading && !captcha ? (
          <View style={styles.actionRow}>
            <PrimaryButton
              label="다시 확인"
              loading={isLoading}
              onPress={onRefresh}
              size="compact"
              style={styles.actionButton}
              variant="secondary"
            />
          </View>
        ) : undefined
      }
      onClose={requestClose}
      presentation="dialog"
      visible={visible}
    >
      <View style={styles.modalHeader}>
        <Text accessibilityRole="header" style={styles.modalTitle}>
          캡차 입력
        </Text>
        {blocking ? null : (
          <Pressable
            accessibilityRole="button"
            onPress={requestClose}
            style={({ pressed }) => [styles.closeButton, pressed && styles.closeButtonPressed]}
          >
            <Text style={styles.closeText}>닫기</Text>
          </Pressable>
        )}
      </View>

      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.modalContent}
        keyboardShouldPersistTaps="handled"
        style={styles.modalScroll}
      >
        {isLoading ? (
          <View style={styles.statePanel}>
            <ActivityIndicator color={theme.colors.primary} />
            <Text style={styles.mutedText}>캡차 확인 중</Text>
          </View>
        ) : null}

        {!isLoading && captcha ? (
          <View style={styles.body}>
            <Text style={styles.promptText}>{captcha.prompt}</Text>
            {imageSource ? (
              <>
                <View style={styles.imageFrame}>
                  <Image
                    cachePolicy="none"
                    contentFit="contain"
                    onError={handleImageError}
                    onLoad={() => setImageErrorMessage(null)}
                    source={imageSource}
                    style={styles.captchaImage}
                  />
                </View>
                {imageErrorMessage ? <Text style={styles.errorText}>{imageErrorMessage}</Text> : null}
              </>
            ) : (
              <Text style={styles.mutedText}>캡차 이미지 주소가 없습니다.</Text>
            )}
            <PrimaryButton
              disabled={isSubmitting || isLoading}
              label="자동 인식 다시 시도"
              loading={isAutoSolving}
              onPress={onAutoRetry}
              size="compact"
              variant="secondary"
            />
            <ThemedTextInput
              accessibilityLabel="보안문자 입력"
              autoCapitalize="none"
              autoCorrect={false}
              editable={!isSubmitting && !isAutoSolving}
              onChangeText={setAnswer}
              onSubmitEditing={() => {
                void submit();
              }}
              placeholder="보안문자 입력"
              returnKeyType="done"
              value={answer}
            />
          </View>
        ) : null}

        {!isLoading && !captcha ? (
          <View style={styles.statePanel}>
            <Text style={styles.mutedText}>{message ?? fallbackMessage}</Text>
          </View>
        ) : null}

        {message && captcha ? <Text style={styles.messageText}>{message}</Text> : null}
        {errorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{errorMessage}</Text> : null}
      </ScrollView>
    </AppModal>
  );
}

const styles = StyleSheet.create({
  modalCard: {
    maxHeight: '90%',
  },
  modalScroll: {
    flexShrink: 1,
  },
  modalContent: {
    gap: theme.spacing.md,
  },
  modalHeader: {
    minHeight: theme.control.touch,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  modalTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  closeButton: {
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.sm,
    paddingHorizontal: theme.spacing.md,
  },
  closeButtonPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  closeText: {
    color: theme.colors.textSecondary,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  body: {
    gap: theme.spacing.md,
  },
  promptText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.medium,
    lineHeight: theme.lineHeight.body,
  },
  imageFrame: {
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.background,
    padding: theme.spacing.sm,
  },
  captchaImage: {
    width: '100%',
    height: 86,
  },
  actionRow: {
    flex: 1,
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  actionButton: {
    flex: 1,
  },
  statePanel: {
    minHeight: 58,
    alignItems: 'center',
    justifyContent: 'center',
    gap: theme.spacing.sm,
  },
  mutedText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.regular,
    lineHeight: theme.lineHeight.body,
    textAlign: 'center',
  },
  messageText: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.medium,
    lineHeight: theme.lineHeight.body,
    textAlign: 'center',
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.medium,
    lineHeight: theme.lineHeight.body,
    textAlign: 'center',
  },
});
