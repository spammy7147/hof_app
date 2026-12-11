import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { Fish, House, Map, ScrollText, Shield, Swords, Users } from 'lucide-react-native';

import { AppModal } from '../../../components/AppModal';
import { PrimaryButton } from '../../../components/PrimaryButton';
import {
  AUTOMATION_TYPE_METADATA,
  AUTOMATION_TYPE_ORDER,
  canAddAutomationType,
  isMapGroupType,
} from '../../../domain/typedAutomation';
import { theme } from '../../../styles/theme';
import type { AutomationType, TypedAutomationEntryResponse } from '../../../types/api';

type Props = {
  entries: readonly TypedAutomationEntryResponse[];
  error: string | null;
  pendingTypes: readonly AutomationType[];
  visible: boolean;
  onAdd: (type: AutomationType) => Promise<boolean>;
  onClose: () => void;
};

const TYPE_DESCRIPTIONS: Readonly<Record<AutomationType, string>> = {
  QUEST: '수락·완료와 전투 퀘스트를 자동으로 진행해요.',
  COLOSSEUM: '마을에서 저장한 5인 팀으로 쿨다운마다 랭킹에 도전해요.',
  HOME_QUEST: '자택 퀘스트의 수락과 완료 보상 수령을 자동으로 처리해요.',
  BATTLE_MAP: '일일 목표 횟수에 맞춰 전투 맵을 실행해요.',
  ADVENTURE_MAP: '쿨다운과 횟수 제한에 맞춰 모험 맵을 진행해요.',
  RAID: '등록부터 누적 전투와 보상 수령까지 한 사이클로 진행해요.',
  UNION: '공유 쿨다운마다 선택한 유니온 맵을 순환해요.',
  FISHING: '일일 횟수가 끝날 때까지 시작과 잡기를 반복해요.',
};

export function AutomationAddSheet({
  entries,
  error,
  pendingTypes,
  visible,
  onAdd,
  onClose,
}: Props) {
  const { height } = useWindowDimensions();
  const submittingTypes = useRef(new Set<AutomationType>());
  const mountedRef = useRef(false);
  const visibleRef = useRef(visible);
  const visibilityGenerationRef = useRef(0);
  const [locallyPending, setLocallyPending] = useState<AutomationType[]>([]);
  const existingTypes = useMemo(() => new Set(entries.map(({ type }) => type)), [entries]);
  const busyTypes = useMemo(
    () => new Set<AutomationType>([...pendingTypes, ...locallyPending]),
    [locallyPending, pendingTypes],
  );

  visibleRef.current = visible;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      visibilityGenerationRef.current += 1;
    };
  }, []);

  useEffect(() => {
    visibilityGenerationRef.current += 1;
    setLocallyPending([]);
    if (!visible) return undefined;
    AccessibilityInfo?.announceForAccessibility?.('자동화 추가 창이 열렸습니다.');
    return undefined;
  }, [visible]);

  async function handleAdd(type: AutomationType) {
    if (!canAddAutomationType(entries, type) || busyTypes.has(type) || submittingTypes.current.has(type)) return;
    const visibilityGeneration = visibilityGenerationRef.current;
    submittingTypes.current.add(type);
    setLocallyPending((current) => [...current, type]);
    try {
      const added = await onAdd(type);
      if (
        added
        && mountedRef.current
        && visibleRef.current
        && visibilityGenerationRef.current === visibilityGeneration
      ) onClose();
    } finally {
      submittingTypes.current.delete(type);
      if (
        mountedRef.current
        && visibleRef.current
        && visibilityGenerationRef.current === visibilityGeneration
      ) {
        setLocallyPending((current) => current.filter((candidate) => candidate !== type));
      }
    }
  }

  return (
    <AppModal
      accessibilityLabel="자동화 추가"
      cardStyle={{ maxHeight: Math.min(height, height * 0.82) }}
      footer={(
        <PrimaryButton
          accessibilityLabel="자동화 추가 닫기"
          label="닫기"
          onPress={onClose}
          size="compact"
          variant="secondary"
        />
      )}
      onClose={onClose}
      presentation="sheet"
      subtitle="필요한 항목만 골라 우선순위에 추가하세요."
      title="자동화 추가"
      visible={visible}
    >
      <ScrollView
        contentContainerStyle={styles.list}
        contentInsetAdjustmentBehavior="never"
        keyboardShouldPersistTaps="handled"
        style={styles.scroller}
      >
        {error ? (
          <View accessibilityLiveRegion="polite" style={styles.errorBanner}>
            <Text style={styles.error}>{error}</Text>
          </View>
        ) : null}
        {AUTOMATION_TYPE_ORDER.map((type) => {
          const metadata = AUTOMATION_TYPE_METADATA[type];
          const exists = !isMapGroupType(type) && existingTypes.has(type);
          const busy = busyTypes.has(type);
          const disabled = !canAddAutomationType(entries, type) || busy;
          return (
            <Pressable
              key={type}
              accessibilityHint={exists ? '이미 추가한 자동화입니다' : '실행 우선순위 끝에 추가합니다'}
              accessibilityLabel={`${metadata.label} 자동화 ${exists ? '추가됨' : '추가'}`}
              accessibilityRole="button"
              accessibilityState={{ disabled, busy }}
              disabled={disabled}
              onPress={() => { void handleAdd(type); }}
              style={({ pressed }) => [
                styles.typeRow,
                disabled && styles.disabled,
                pressed && !disabled && styles.pressed,
              ]}
            >
              <View style={styles.typeIcon}><AutomationTypeIcon type={type} /></View>
              <View style={styles.typeCopy}>
                <Text style={styles.typeLabel}>{metadata.label}</Text>
                <Text style={styles.typeDescription}>{TYPE_DESCRIPTIONS[type]}</Text>
              </View>
              {busy ? (
                <ActivityIndicator
                  accessibilityLabel={`${metadata.label} 추가 중`}
                  color={theme.colors.primary}
                  size="small"
                />
              ) : (
                <Text style={[styles.typeState, !exists && styles.typeStateAvailable]}>
                  {exists ? '추가됨' : '추가'}
                </Text>
              )}
            </Pressable>
          );
        })}
      </ScrollView>
    </AppModal>
  );
}

function AutomationTypeIcon({ type }: { type: AutomationType }) {
  const iconProps = { color: theme.colors.primary, size: 20 };
  const icon = AUTOMATION_TYPE_METADATA[type].icon;
  if (icon === 'scroll-text') return <ScrollText {...iconProps} />;
  if (icon === 'home') return <House {...iconProps} />;
  if (icon === 'swords') return <Swords {...iconProps} />;
  if (icon === 'map') return <Map {...iconProps} />;
  if (icon === 'raid') return <Shield {...iconProps} />;
  if (icon === 'union') return <Users {...iconProps} />;
  return <Fish {...iconProps} />;
}

const styles = StyleSheet.create({
  scroller: { flexShrink: 1 },
  list: { gap: theme.spacing.sm },
  errorBanner: {
    backgroundColor: theme.colors.dangerSoft,
    borderRadius: theme.radius.sm,
    paddingHorizontal: theme.layout.cardPadding,
    paddingVertical: theme.spacing.md,
  },
  error: {
    color: theme.colors.danger,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
  },
  typeRow: {
    alignItems: 'center',
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    flexDirection: 'row',
    gap: theme.spacing.md,
    minHeight: theme.control.touch,
    padding: theme.layout.cardPadding,
    minWidth: theme.control.touch,
  },
  typeIcon: {
    alignItems: 'center',
    backgroundColor: theme.colors.header,
    borderRadius: theme.radius.sm,
    height: theme.control.touch,
    justifyContent: 'center',
    width: theme.control.touch,
  },
  typeCopy: { flex: 1, minWidth: 0, gap: theme.spacing.xs },
  typeLabel: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  typeDescription: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  typeState: {
    backgroundColor: theme.colors.header,
    borderRadius: theme.radius.pill,
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
    overflow: 'hidden',
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.xs,
  },
  typeStateAvailable: {
    backgroundColor: theme.colors.primaryFill,
    color: theme.colors.primaryInk,
    fontWeight: theme.fontWeight.semibold,
  },
  pressed: { opacity: 0.72 },
  disabled: { opacity: 0.48 },
});
