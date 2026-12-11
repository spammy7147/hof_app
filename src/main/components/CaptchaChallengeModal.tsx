import { Image, type ImageSource } from 'expo-image';
import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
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
  blockingSource: 'battle' | 'town' | null;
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
  blockingSource,
}: CaptchaChallengeModalProps) {
  const [answer, setAnswer] = useState('');
  const [imageErrorMessage, setImageErrorMessage] = useState<string | null>(null);
  const trimmedAnswer = answer.trim();
  const busy = isLoading || isSubmitting || isAutoSolving;

  /**
   * 새 캡차가 열릴 때 이전 입력값을 지워서 다른 캡차 답이 섞이지 않게 한다.
   */
  useEffect(() => {
    setAnswer('');
    setImageErrorMessage(null);
  }, [captcha?.id, captcha?.preparationVersion, visible]);

  const handleImageError = useCallback(() => {
    setImageErrorMessage('캡차 이미지를 불러오지 못했습니다. 새로고침해 주세요.');
  }, []);

  const requestClose = useCallback(() => {
    onRequestClose?.();
  }, [onRequestClose]);

  /**
   * 입력값을 부모 컴포넌트로 전달하고, 성공/재시도 여부에 따라 입력칸을 비운다.
   */
  const submit = useCallback(async () => {
    if (!trimmedAnswer || busy) return;

    const shouldClearAnswer = await onSubmit(trimmedAnswer);
    if (shouldClearAnswer !== false) {
      setAnswer('');
    }
  }, [busy, onSubmit, trimmedAnswer]);

  return (
    <AppModal
      accessibilityLabel="캡차 입력"
      animationType="fade"
      cardStyle={styles.modalCard}
      footer={
        <View style={styles.actionRow}>
          <PrimaryButton
            disabled={busy}
            label={captcha ? '새로고침' : '다시 확인'}
            loading={isLoading}
            onPress={onRefresh}
            size="compact"
            style={styles.actionButton}
            variant="secondary"
          />
          {captcha ? (
            <PrimaryButton
              disabled={!trimmedAnswer || busy}
              label="제출"
              loading={isSubmitting}
              onPress={() => {
                void submit();
              }}
              size="compact"
              style={styles.actionButton}
            />
          ) : null}
        </View>
      }
      onClose={requestClose}
      presentation="dialog"
      visible={visible}
    >
      <View style={styles.modalHeader}>
        <Text accessibilityRole="header" style={styles.modalTitle}>
          캡차 입력
        </Text>
        <PrimaryButton
          label={blockingSource === 'battle' ? '전투 취소' : blockingSource === 'town' ? '마을 작업 취소' : '닫기'}
          onPress={requestClose}
          size="compact"
          variant="secondary"
        />
      </View>

      <ScrollView
        automaticallyAdjustKeyboardInsets
        contentContainerStyle={styles.modalContent}
        keyboardShouldPersistTaps="handled"
        style={styles.modalScroll}
      >
        {blockingSource ? (
          <Text style={styles.mutedText}>
            {blockingSource === 'battle'
              ? '닫으면 대기 중인 수동 전투가 취소됩니다. 홈 또는 설정에서 전투 관문 대기를 다시 열 수 있으며, 비전투 자동화는 계속됩니다.'
              : '닫으면 대기 중인 마을 작업이 취소됩니다.'}
          </Text>
        ) : null}

        {!captcha && busy ? (
          <View style={styles.statePanel}>
            <ActivityIndicator color={theme.colors.primary} />
            <Text style={styles.mutedText}>{isLoading ? '캡차 확인 중' : '캡차 인증 요청 처리 중'}</Text>
          </View>
        ) : null}

        {!isLoading && captcha ? (
          <View style={styles.body}>
            <Text style={styles.promptText}>{captcha.prompt}</Text>
            {imageSource ? (
              <>
                <View style={styles.imageFrame}>
                  <Image
                    accessibilityLabel="보안문자 이미지"
                    accessible
                    cachePolicy="none"
                    contentFit="contain"
                    onError={handleImageError}
                    onLoad={() => setImageErrorMessage(null)}
                    source={imageSource}
                    style={styles.captchaImage}
                  />
                </View>
                {imageErrorMessage ? <Text accessibilityRole="alert" style={styles.errorText}>{imageErrorMessage}</Text> : null}
              </>
            ) : (
              <Text accessibilityRole="alert" style={styles.errorText}>캡차 이미지가 없습니다. 새로고침해 주세요.</Text>
            )}
            <PrimaryButton
              disabled={busy}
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
              autoFocus
              editable={!busy}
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

        {!busy && !captcha ? (
          <View style={styles.statePanel}>
            {errorMessage ? (
              <Text accessibilityRole="alert" style={styles.errorText}>캡차를 확인하지 못했습니다.</Text>
            ) : (
              <Text style={styles.mutedText}>대기 중인 캡차가 없습니다.</Text>
            )}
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
