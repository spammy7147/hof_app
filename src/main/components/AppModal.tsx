import type { ReactNode } from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { theme } from '../styles/theme';

export type AppModalPresentation = 'dialog' | 'sheet' | 'fullscreen';

export type AppModalProps = {
  visible: boolean;
  onClose: () => void;
  title?: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
  presentation?: AppModalPresentation;
  animationType?: 'none' | 'slide' | 'fade';
  cardStyle?: StyleProp<ViewStyle>;
  accessibilityLabel?: string;
  backdropDismissible?: boolean;
};

/**
 * 단일 오버레이 스크림·12px 반경 카드·키보드 및 SafeArea 대응을 통합한 공용 모달이다.
 */
export function AppModal({
  visible,
  onClose,
  title,
  subtitle,
  children,
  footer,
  presentation = 'dialog',
  animationType,
  cardStyle,
  accessibilityLabel,
  backdropDismissible = true,
}: AppModalProps) {
  const isFullscreen = presentation === 'fullscreen';
  const isSheet = presentation === 'sheet';
  const isWeb = Platform.OS === 'web';
  const resolvedAnimationType = animationType ?? (isSheet ? 'slide' : 'fade');
  const hasHeader = title != null || subtitle != null;

  const modalContent = (
    <>
      {hasHeader ? (
        <View style={styles.header}>
          {title != null ? (
            <Text accessibilityRole="header" style={styles.title}>
              {title}
            </Text>
          ) : null}
          {subtitle != null ? <Text style={styles.subtitle}>{subtitle}</Text> : null}
        </View>
      ) : null}
      <View style={isFullscreen ? styles.fullscreenBody : styles.body}>{children}</View>
      {footer != null ? <View style={styles.footer}>{footer}</View> : null}
    </>
  );

  return (
    <Modal
      {...(isWeb ? { 'aria-label': accessibilityLabel ?? title } : {})}
      animationType={resolvedAnimationType}
      // React Native Web routes Escape to the active modal's onRequestClose.
      onRequestClose={isWeb && (!visible || !backdropDismissible) ? undefined : onClose}
      transparent={!isFullscreen}
      visible={visible}
    >
      {isFullscreen ? (
        <SafeAreaView edges={['top', 'bottom']} style={styles.fullscreenSafeArea}>
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={styles.keyboardAvoiding}
          >
            <View
              accessibilityLabel={accessibilityLabel ?? title}
              accessibilityViewIsModal
              style={[styles.fullscreenCard, cardStyle]}
            >
              {modalContent}
            </View>
          </KeyboardAvoidingView>
        </SafeAreaView>
      ) : (
        <View style={[styles.overlay, isSheet ? styles.overlaySheet : styles.overlayDialog]}>
          {isWeb ? (
            <div
              aria-hidden="true"
              onClick={backdropDismissible ? onClose : undefined}
              style={{ position: 'absolute', inset: 0 }}
            />
          ) : (
            <Pressable
              accessibilityLabel="모달 배경 닫기"
              accessibilityRole="button"
              accessibilityState={{ disabled: !backdropDismissible }}
              disabled={!backdropDismissible}
              onPress={backdropDismissible ? onClose : undefined}
              style={styles.backdrop}
            />
          )}
          {isSheet ? (
            <KeyboardAvoidingView
              behavior={Platform.OS === 'ios' ? 'padding' : undefined}
              pointerEvents="box-none"
              style={[styles.keyboardContainer, styles.keyboardSheet]}
            >
              <SafeAreaView edges={['bottom']} style={[styles.sheetCard, cardStyle]}>
                <View
                  accessibilityLabel={accessibilityLabel ?? title}
                  accessibilityViewIsModal
                  style={styles.sheetInner}
                >
                  {modalContent}
                </View>
              </SafeAreaView>
            </KeyboardAvoidingView>
          ) : (
            <SafeAreaView edges={['top', 'bottom']} pointerEvents="box-none" style={styles.dialogSafeArea}>
              <KeyboardAvoidingView
                behavior={Platform.OS === 'ios' ? 'padding' : undefined}
                pointerEvents="box-none"
                style={[styles.keyboardContainer, styles.keyboardDialog]}
              >
                <View
                  accessibilityLabel={accessibilityLabel ?? title}
                  accessibilityViewIsModal
                  style={[styles.dialogCard, cardStyle]}
                >
                  {modalContent}
                </View>
              </KeyboardAvoidingView>
            </SafeAreaView>
          )}
        </View>
      )}
    </Modal>
  );
}

const styles = StyleSheet.create({
  fullscreenSafeArea: {
    flex: 1,
    backgroundColor: theme.colors.background,
  },
  keyboardAvoiding: {
    flex: 1,
  },
  fullscreenCard: {
    flex: 1,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.xl,
    gap: theme.layout.sectionGap,
  },
  overlay: {
    flex: 1,
    backgroundColor: theme.colors.overlay,
  },
  overlayDialog: {
    justifyContent: 'center',
    alignItems: 'center',
    padding: theme.spacing.xxl,
  },
  overlaySheet: {
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  dialogSafeArea: {
    flex: 1,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyboardContainer: {
    flex: 1,
    width: '100%',
    maxHeight: '100%',
  },
  keyboardDialog: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  keyboardSheet: {
    justifyContent: 'flex-end',
  },
  dialogCard: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '100%',
    backgroundColor: theme.colors.surface,
    borderRadius: theme.radius.lg,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    padding: theme.spacing.xl,
    gap: theme.layout.sectionGap,
  },
  sheetCard: {
    width: '100%',
    maxHeight: '100%',
    backgroundColor: theme.colors.surface,
    borderTopLeftRadius: theme.radius.lg,
    borderTopRightRadius: theme.radius.lg,
    borderTopWidth: 1,
    borderColor: theme.colors.borderDefault,
  },
  sheetInner: {
    flexShrink: 1,
    minHeight: 0,
    padding: theme.spacing.xl,
    gap: theme.layout.sectionGap,
  },
  header: {
    flexShrink: 0,
    gap: theme.spacing.xs,
  },
  title: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  subtitle: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  body: {
    flexShrink: 1,
    minHeight: 0,
    gap: theme.spacing.md,
  },
  fullscreenBody: {
    flex: 1,
    minHeight: 0,
    gap: theme.spacing.md,
  },
  footer: {
    flexShrink: 0,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: theme.spacing.md,
  },
});
