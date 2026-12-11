import { useEffect } from "react";
import { ActivityIndicator, BackHandler, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { RefreshCw } from "lucide-react-native";

import { displayCharacterName, formatCharacterLevel } from "../domain/characters";
import { ScreenHeader } from "./ScreenHeader";
import { CharacterSettingsNavigator } from "../features/characters/CharacterSettingsNavigator";
import type { CharacterManagementHubResource } from "../domain/characterManagementHubModule";
import { theme } from "../styles/theme";

type CharacterDetailProps = {
  characterHub: CharacterManagementHubResource;
  active?: boolean;
};

/** 조회 상태에 관계없이 목록 복귀를 제공하고 정상 상세의 탭 탐색을 조립한다. */
export function CharacterDetail({ characterHub, active = true }: CharacterDetailProps) {
  const {
    selectedCharacter: character,
    detail,
    isLoading,
    errorMessage,
    warningMessage,
  } = characterHub;
  const ready = !isLoading && !errorMessage && detail != null;
  const close = characterHub.actions.close;
  useEffect(() => {
    if (!active || !character || ready) return;
    const subscription = BackHandler.addEventListener("hardwareBackPress", () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [active, character, close, ready]);
  if (!character) return null;
  const headerCharacter = {
    ...character,
    name: detail?.name?.trim() || character.name,
    level: detail?.level ?? character.level,
  };
  return (
    <View style={styles.screen}>
      <ScreenHeader
        chrome
        backAccessibilityLabel="캐릭터 목록으로"
        onBack={close}
        right={
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="캐릭터 동기화"
            accessibilityState={{ busy: isLoading, disabled: isLoading }}
            disabled={isLoading}
            onPress={() => void characterHub.actions.refresh()}
            style={({ pressed }) => [
              styles.iconButton,
              isLoading && styles.disabled,
              pressed && !isLoading && styles.iconButtonPressed,
            ]}
          >
            <RefreshCw color={theme.colors.text} size={18} />
          </Pressable>
        }
        title={displayCharacterName(headerCharacter)}
        subtitle={formatCharacterLevel(headerCharacter)}
      />
      {(isLoading || errorMessage) && characterHub.readPreview ? (
        <ScrollView accessibilityLabel="이전 캐릭터 상세" style={styles.preview}>
          <Text style={styles.muted}>이전 정보 · 최신 확인 전에는 변경할 수 없습니다.</Text>
          <Text style={styles.previewTitle}>{characterHub.readPreview.name}</Text>
          {characterHub.readPreview.lines.map((line, index) => (
            <Text key={index} style={styles.muted}>{line}</Text>
          ))}
        </ScrollView>
      ) : null}
      {isLoading ? (
        <View style={styles.loading}>
          <ActivityIndicator color={theme.colors.primary} />
          <Text style={styles.muted}>캐릭터 정보를 불러오는 중입니다.</Text>
        </View>
      ) : errorMessage ? (
        <Text accessibilityRole="alert" style={styles.error}>{errorMessage}</Text>
      ) : !detail ? (
        <Text accessibilityRole="alert" style={styles.error}>캐릭터 정보를 표시할 수 없습니다.</Text>
      ) : (
        <>
          {warningMessage ? (
            <Text accessibilityRole="alert" style={styles.warning}>
              {warningMessage}
            </Text>
          ) : null}
          <CharacterSettingsNavigator
            key={character.id}
            characterHub={characterHub}
            active={active}
          />
        </>
      )}
    </View>
  );
}

/** 구형 fixture 테스트와 저장 데이터 변환에만 쓰는 호환 helper. */
export function extractAvailableStatPoints(
  statusLines: string[],
): number | null {
  for (const line of statusLines) {
    const match = line.match(/Status\s*[^\d]*Point\s*:\s*(\d+)/i);
    if (match) return Number(match[1]);
  }
  return null;
}

export function statGroupLabel(groupId: string): string {
  return groupId.replace(/^up/i, "").toUpperCase();
}

export function extractPrimaryStatValues(
  statusLines: string[],
): Record<string, string> {
  const values: Record<string, string> = {};
  for (const line of statusLines) {
    const match = line.match(/^\s*(STR|INT|DEX|SPD|LUK)\s*:\s*([^([]+)/i);
    if (match) {
      const parts = match[2]!.match(/-?\d+/g)?.map(Number) ?? [];
      values[match[1]!.toUpperCase()] =
        parts.length > 0
          ? String(parts.reduce((sum, value) => sum + value, 0))
          : match[2]!.trim();
    }
  }
  return values;
}


const styles = StyleSheet.create({
  preview: {
    maxHeight: "65%",
    padding: theme.spacing.md,
  },
  previewTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
    marginVertical: theme.spacing.xs,
  },
  screen: {
    flex: 1,
    minHeight: 0,
  },
  iconButton: {
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius.sm,
    minHeight: theme.control.touchTarget,
    minWidth: theme.control.touchTarget,
  },
  iconButtonPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  disabled: {
    opacity: 0.48,
  },
  loading: {
    minHeight: 108,
    alignItems: "center",
    justifyContent: "center",
    gap: theme.spacing.sm,
  },
  muted: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    color: theme.colors.textMuted,
  },
  error: {
    fontSize: theme.fontSize.body,
    color: theme.colors.danger,
    padding: theme.spacing.md,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
  warning: {
    fontSize: theme.fontSize.body,
    color: theme.colors.warning,
    backgroundColor: theme.colors.warningSoft,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.medium,
  },
});
