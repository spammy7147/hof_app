import { Image, type ImageSource } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { theme } from '../styles/theme';
import type { CaptchaChallengeResponse } from '../types/api';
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
    if (blocking) {
      onRequestClose?.();
      return;
    }

    onRequestClose?.();
  }, [blocking, onRequestClose]);

  /**
   * 입력값을 부모 컴포넌트로 전달하고, 성공/재시도 여부에 따라 입력칸을 비운다.
   */
  const submit = useCallback(async () => {
    if (!trimmedAnswer || isSubmitting || isAutoSolving) return;

    const shouldClearAnswer = await onSubmit(trimmedAnswer);
    if (shouldClearAnswer !== false) {
      setAnswer('');
    }
  }, [isAutoSolving, isSubmitting, onSubmit, trimmedAnswer]);

  const fallbackMessage = '대기 중인 캡차가 없습니다.';
  const canCancelBlockingError = blocking && !isLoading && !captcha && Boolean(errorMessage);

  return (
    <Modal
      animationType="fade"
      onRequestClose={requestClose}
      presentationStyle="overFullScreen"
      transparent
      visible={visible}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        keyboardVerticalOffset={0}
        style={styles.keyboardAvoider}
      >
        <View accessibilityViewIsModal style={styles.modalRoot}>
          <Pressable
            accessibilityLabel="캡차 모달 닫기"
            accessibilityRole="button"
            disabled={blocking && !canCancelBlockingError}
            onPress={requestClose}
            style={styles.modalBackdrop}
          />
          <View style={styles.modalCard}>
          <View style={styles.modalHeader}>
            <Text style={styles.modalTitle}>캡차 입력</Text>
            {blocking ? null : (
              <Pressable accessibilityRole="button" onPress={requestClose} style={styles.closeButton}>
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
                <ActivityIndicator color={theme.colors.accentGreen} />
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
                    {imageErrorMessage ? (
                      <Text accessibilityRole="alert" style={styles.errorText}>{imageErrorMessage}</Text>
                    ) : null}
                  </>
                ) : (
                  <Text style={styles.mutedText}>캡차 이미지 주소가 없습니다.</Text>
                )}
                <PrimaryButton
                  label="자동 인식 다시 시도"
                  variant="secondary"
                  loading={isAutoSolving}
                  disabled={isSubmitting || isLoading}
                  onPress={onAutoRetry}
                />
                <TextInput
                  accessibilityLabel="보안문자 입력"
                  autoCapitalize="none"
                  autoCorrect={false}
                  editable={!isSubmitting && !isAutoSolving}
                  onChangeText={setAnswer}
                  onSubmitEditing={() => {
                    void submit();
                  }}
                  placeholder="보안문자 입력"
                  placeholderTextColor={theme.colors.textMuted}
                  returnKeyType="done"
                  style={styles.input}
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
          {!isLoading && captcha ? (
            <View style={styles.actionRow}>
              <PrimaryButton
                label="새로고침"
                variant="secondary"
                loading={isLoading}
                disabled={isAutoSolving || isSubmitting || isLoading}
                onPress={onRefresh}
                style={styles.actionButton}
              />
              <PrimaryButton
                label="제출"
                loading={isSubmitting}
                disabled={trimmedAnswer.length === 0 || isAutoSolving}
                onPress={() => {
                  void submit();
                }}
                style={styles.actionButton}
              />
            </View>
          ) : null}
          {!isLoading && !captcha ? (
            canCancelBlockingError ? (
              <View style={styles.actionRow}>
                <PrimaryButton
                  label="취소"
                  variant="secondary"
                  onPress={requestClose}
                  style={styles.actionButton}
                />
                <PrimaryButton
                  label="새로고침"
                  loading={isLoading}
                  onPress={onRefresh}
                  style={styles.actionButton}
                />
              </View>
            ) : (
              <PrimaryButton
                label="다시 확인"
                variant="secondary"
                loading={isLoading}
                onPress={onRefresh}
              />
            )
          ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  keyboardAvoider: {
    flex: 1,
  },
  modalRoot: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: theme.spacing.lg,
  },
  modalBackdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: theme.colors.overlay,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  modalCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '90%',
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.md,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.md,
  },
  modalScroll: {
    flexShrink: 1,
  },
  modalContent: {
    gap: theme.spacing.md,
  },
  modalHeader: {
    minHeight: 38,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: theme.spacing.md,
  },
  modalTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    fontWeight: '900',
  },
  closeButton: {
    minHeight: theme.control.touch,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderCurve: 'continuous',
    paddingHorizontal: theme.spacing.md,
    minWidth: theme.control.touch,
  },
  closeText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    fontWeight: '900',
  },
  body: {
    gap: theme.spacing.md,
  },
  promptText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    fontWeight: '800',
    lineHeight: theme.lineHeight.body,
  },
  imageFrame: {
    minHeight: 54,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.background,
    padding: theme.spacing.sm,
  },
  captchaImage: {
    width: '100%',
    height: 86,
  },
  input: {
    minHeight: theme.control.input,
    color: theme.colors.text,
    borderWidth: 1,
    borderColor: theme.colors.border,
    borderRadius: theme.radius.sm,
    borderCurve: 'continuous',
    backgroundColor: theme.colors.surfaceAlt,
    paddingHorizontal: theme.spacing.md,
    fontSize: theme.fontSize.body,
    fontWeight: '800',
    minWidth: theme.control.touch,
  },
  actionRow: {
    flexDirection: 'row',
    gap: theme.spacing.sm,
  },
  actionButton: {
    minWidth: theme.control.touch,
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
    fontWeight: '800',
    lineHeight: theme.lineHeight.caption,
    textAlign: 'center',
  },
  messageText: {
    color: theme.colors.accentAmber,
    fontSize: theme.fontSize.body,
    fontWeight: '800',
    lineHeight: theme.lineHeight.caption,
    textAlign: 'center',
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.body,
    fontWeight: '800',
    lineHeight: theme.lineHeight.caption,
    textAlign: 'center',
  },
});
