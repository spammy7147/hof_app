import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Image,
  Keyboard,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { AppAlert as Alert } from "../platform/AppAlert";
import { focusAccessibilityTarget, getAccessibilityFocusTarget } from "../platform/accessibilityFocus";

import { AppModal } from "./AppModal";
import { FormField, ThemedTextInput } from "./FormField";
import { PrimaryButton } from "./PrimaryButton";
import { SearchInput, useDebouncedSearch } from "./SearchInput";
import { SegmentedControl } from "./SegmentedControl";
import {
  displayCharacterName,
  formatCharacterLevel,
  sortCharactersByRosterOrder,
} from "../domain/characters";
import { normalizeHofAssetUrl } from "../domain/hofAssets";
import { toUserFacingErrorMessage } from "../domain/userFacingErrors";
import { theme } from "../styles/theme";
import type { HofCharacter } from "../types/api";
import type { CharacterManagementHubResource } from "../domain/characterManagementHubModule";

type CharacterListProps = {
  characterHub: CharacterManagementHubResource;
  active?: boolean;
  authenticated: boolean;
  onSyncRoster?: () => Promise<void>;
  syncBusy?: boolean;
  syncStatus?: string | null;
};

const EMPTY_LIFECYCLE = {
  ACTIVE: "사용 중인 캐릭터가 없습니다.",
  MISSING: "사라진 캐릭터가 없습니다.",
  ARCHIVED: "보관된 캐릭터가 없습니다.",
};

/**
 * 동기화된 캐릭터 목록을 HOF roster 원본 순서로 보여주는 화면 조각이다.
 */
export function CharacterList({
  characterHub,
  active = true,
  authenticated,
  onSyncRoster,
  syncBusy = false,
  syncStatus,
}: CharacterListProps) {
  const { characters } = characterHub;
  const [lifecycle, setLifecycle] = useState<"ACTIVE" | "MISSING" | "ARCHIVED">(
    "ACTIVE",
  );
  const { query, filter, changeQuery } = useDebouncedSearch();
  const listRef = useRef<FlatList<HofCharacter>>(null);
  const lifecycleRef = useRef<View>(null);
  const searchInputRef = useRef<TextInput>(null);
  const rowRefs = useRef(new Map<number, View>());
  const currentOffset = useRef(0);
  const returnTo = useRef<{ characterId: number; offset: number; index: number } | null>(null);
  const restoringFocus = useRef(false);
  const finishFocusRestore = useCallback((node: View | TextInput | null) => {
    focusAccessibilityTarget(getAccessibilityFocusTarget(node));
    returnTo.current = null;
    restoringFocus.current = false;
  }, []);
  const setRowRef = useCallback((id: number, node: View | null) => {
    if (node) rowRefs.current.set(id, node);
    else rowRefs.current.delete(id);
    if (active && node && restoringFocus.current && returnTo.current?.characterId === id) {
      finishFocusRestore(node);
    }
  }, [active, finishFocusRestore]);
  const [linkTarget, setLinkTarget] = useState<HofCharacter | null>(null);
  const [copySource, setCopySource] = useState<HofCharacter | null>(null);
  const [copyQuery, setCopyQuery] = useState("");
  const [newHofCharacterId, setNewHofCharacterId] = useState("");
  const [linkPending, setLinkPending] = useState(false);
  const [linkError, setLinkError] = useState<string | null>(null);
  const [restoringCharacterId, setRestoringCharacterId] = useState<number | null>(
    null,
  );
  const activeCount = useMemo(
    () => characters.filter((item) => (item.lifecycle ?? "ACTIVE") === "ACTIVE").length,
    [characters],
  );
  const missingCount = useMemo(
    () => characters.filter((item) => (item.lifecycle ?? "ACTIVE") === "MISSING").length,
    [characters],
  );
  const archivedCount = useMemo(
    () => characters.filter((item) => (item.lifecycle ?? "ACTIVE") === "ARCHIVED").length,
    [characters],
  );
  const hasSecondaryLifecycles = missingCount > 0 || archivedCount > 0 || lifecycle !== "ACTIVE";
  const lifecycleCount = { ACTIVE: activeCount, MISSING: missingCount, ARCHIVED: archivedCount }[lifecycle];
  const visibleCharacters = useMemo(
    () =>
      characters.filter(
        (character) =>
          (character.lifecycle ?? "ACTIVE") === lifecycle &&
          `${character.name} ${character.job}`
            .toLowerCase()
            .includes(filter.toLowerCase()),
      ),
    [characters, lifecycle, filter],
  );
  const orderedCharacters = useMemo(
    () => sortCharactersByRosterOrder(visibleCharacters),
    [visibleCharacters],
  );
  const copyTargets = useMemo(
    () =>
      characters.filter(
        (item) =>
          (item.lifecycle ?? "ACTIVE") === "ACTIVE" &&
          item.id !== copySource?.id &&
          `${item.name} ${item.job}`
            .toLowerCase()
            .includes(copyQuery.toLowerCase()),
      ),
    [characters, copyQuery, copySource?.id],
  );
  const charactersById = useMemo(
    () => new Map(characters.map((character) => [character.id, character])),
    [characters],
  );
  useEffect(() => {
    if (!active) {
      restoringFocus.current = false;
      return;
    }
    const target = returnTo.current;
    if (!target) return;
    restoringFocus.current = true;
    listRef.current?.scrollToOffset({ offset: target.offset, animated: false });
    const index = orderedCharacters.findIndex((item) => item.id === target.characterId);
    const row = index < 0 ? null : rowRefs.current.get(target.characterId);
    if (index >= 0 && (index !== target.index || !row)) {
      // 마운트된 행도 화면 밖에 있을 수 있으므로 순서가 바뀌면 현재 위치로 이동한다.
      listRef.current?.scrollToIndex({ index, animated: false });
      if (row) finishFocusRestore(row);
    } else {
      finishFocusRestore(row ?? lifecycleRef.current ?? searchInputRef.current);
    }
  }, [active, finishFocusRestore, orderedCharacters]);
  /**
   * row 컴포넌트는 ID만 넘기므로 실제 캐릭터 객체를 찾아 상위 화면에 전달한다.
   */
  const handlePressCharacter = useCallback(
    (characterId: number) => {
      const character = charactersById.get(characterId);
      if (character) {
        returnTo.current = { characterId, offset: currentOffset.current, index: orderedCharacters.findIndex((item) => item.id === characterId) };
        restoringFocus.current = false;
        Keyboard.dismiss();
        void characterHub.actions.select(character);
      }
    },
    [characterHub.actions, charactersById, orderedCharacters],
  );
  const handleRestoreCharacter = useCallback(
    async (characterId: number) => {
      if (!characterHub.actions.restoreCharacter || restoringCharacterId !== null) return;
      setRestoringCharacterId(characterId);
      try {
        await characterHub.actions.restoreCharacter(characterId);
      } catch (error) {
        Alert.alert(
          "복원 실패",
          error instanceof Error ? error.message : "캐릭터를 복원하지 못했습니다.",
        );
      } finally {
        setRestoringCharacterId(null);
      }
    },
    [characterHub.actions, restoringCharacterId],
  );
  const archiveCharacter = characterHub.actions.archiveCharacter;
  const deleteCharacterPermanently = characterHub.actions.deleteCharacterPermanently;
  const handleArchiveCharacter = useCallback((id: number) => {
    void archiveCharacter?.(id);
  }, [archiveCharacter]);
  const handleDeleteCharacter = useCallback((id: number) => {
    const target = charactersById.get(id);
    if (!target || !deleteCharacterPermanently) return;
    Alert.alert(
      "영구 삭제",
      target.name + "의 보관된 설정을 영구 삭제하시겠습니까?",
      [
        { text: "취소", style: "cancel" },
        { text: "삭제", style: "destructive", onPress: () => void deleteCharacterPermanently(id) },
      ],
    );
  }, [charactersById, deleteCharacterPermanently]);
  const handleLinkCharacter = useCallback((id: number) => {
    const target = charactersById.get(id);
    if (!target) return;
    setNewHofCharacterId("");
    setLinkError(null);
    setLinkTarget(target);
  }, [charactersById]);
  const handleCopyCharacter = useCallback((id: number) => {
    const target = charactersById.get(id);
    if (!target) return;
    setCopyQuery("");
    setCopySource(target);
  }, [charactersById]);
  const linkRequestPending = useRef(false);
  const linkAction = characterHub.actions.linkRosterCharacter;
  const canSubmitLink = linkAction != null && !linkPending && newHofCharacterId.trim().length > 0;
  const closeLink = () => {
    if (!linkPending) setLinkTarget(null);
  };
  const submitLink = async () => {
    if (!linkAction || !linkTarget || !canSubmitLink || linkRequestPending.current) return;
    linkRequestPending.current = true;
    Keyboard.dismiss();
    setLinkError(null);
    setLinkPending(true);
    try {
      await linkAction(linkTarget.id, newHofCharacterId.trim());
      setLinkTarget(null);
    } catch (error) {
      setLinkError(toUserFacingErrorMessage(error));
    } finally {
      linkRequestPending.current = false;
      setLinkPending(false);
    }
  };
  /**
   * FlatList의 캐릭터 한 명 row를 렌더링한다.
   */
  const renderItem = useCallback(
    ({ item }: { item: HofCharacter }) => (
      <CharacterRow
        characterId={item.id}
        imageUrl={item.imageUrl ?? null}
        job={item.job.trim() || "미분류"}
        levelText={formatCharacterLevel(item)}
        name={displayCharacterName(item)}
        lifecycle={item.lifecycle ?? "ACTIVE"}
        onPressCharacter={handlePressCharacter}
        onRowRef={setRowRef}
        onArchive={handleArchiveCharacter}
        restoring={restoringCharacterId === item.id}
        restoreDisabled={restoringCharacterId !== null}
        onRestore={handleRestoreCharacter}
        onDelete={handleDeleteCharacter}
        onLink={handleLinkCharacter}
        onCopy={handleCopyCharacter}
      />
    ),
    [
      handleArchiveCharacter,
      handleCopyCharacter,
      handleDeleteCharacter,
      handleLinkCharacter,
      handlePressCharacter,
      handleRestoreCharacter,
      restoringCharacterId,
      setRowRef,
    ],
  );
  if (characters.length === 0) {
    return (
      <View ref={lifecycleRef} style={styles.empty}>
        <Text accessibilityRole="header" style={styles.emptyTitle}>
          {authenticated ? "동기화된 캐릭터가 없습니다" : "캐릭터 0명"}
        </Text>
        {!authenticated ? <Text style={styles.emptyText}>로그인 후 캐릭터 동기화를 진행하세요.</Text> : null}
        {authenticated && onSyncRoster ? (
          <PrimaryButton
            label="목록 동기화"
            size="compact"
            disabled={syncBusy}
            onPress={() => { void onSyncRoster(); }}
          />
        ) : null}
        {authenticated && syncStatus ? (
          <Text accessibilityLiveRegion="polite" style={styles.emptyText}>{syncStatus}</Text>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.list}>
      {hasSecondaryLifecycles ? (
        <SegmentedControl
          itemRole="button"
          onChange={setLifecycle}
          options={[
            {
              value: "ACTIVE",
              label: `캐릭터 ${activeCount}`,
              accessibilityLabel: "캐릭터",
              ref: lifecycle === "ACTIVE" ? lifecycleRef : undefined,
            },
            {
              value: "MISSING",
              label: `사라짐 ${missingCount}`,
              accessibilityLabel: "사라짐",
              ref: lifecycle === "MISSING" ? lifecycleRef : undefined,
            },
            {
              value: "ARCHIVED",
              label: `보관함 ${archivedCount}`,
              accessibilityLabel: "보관함",
              ref: lifecycle === "ARCHIVED" ? lifecycleRef : undefined,
            },
          ]}
          style={styles.lifecycleTabs}
          value={lifecycle}
        />
      ) : null}
      <SearchInput
        accessibilityLabel="캐릭터 검색"
        onChangeText={changeQuery}
        placeholder="이름·직업 검색"
        ref={searchInputRef}
        style={styles.search}
        value={query}
      />
      <FlatList
        accessibilityLabel="캐릭터 목록"
        ref={listRef}
        onScroll={(event) => {
          if (active) currentOffset.current = event.nativeEvent.contentOffset.y;
        }}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          if (active && restoringFocus.current) {
            listRef.current?.scrollToOffset({ offset: index * averageItemLength, animated: false });
          }
        }}
        scrollEventThrottle={16}
        contentContainerStyle={styles.listContent}
        contentInsetAdjustmentBehavior="automatic"
        data={orderedCharacters}
        ItemSeparatorComponent={ListItemSeparator}
        keyExtractor={(item) => String(item.id)}
        renderItem={renderItem}
        style={styles.list}
        ListEmptyComponent={
          <View style={styles.empty}>
            {filter.trim() && lifecycleCount > 0 ? (
              <>
                <Text style={styles.emptyText}>“{filter}” 검색 결과가 없습니다.</Text>
                <PrimaryButton
                  label="검색어 지우기"
                  accessibilityLabel="캐릭터 검색어 지우기"
                  size="compact"
                  variant="secondary"
                  onPress={() => changeQuery("")}
                />
              </>
            ) : <Text style={styles.emptyText}>{EMPTY_LIFECYCLE[lifecycle]}</Text>}
          </View>
        }
      />
      <AppModal
        backdropDismissible={!linkPending}
        cardStyle={styles.linkCard}
        footer={
          <View style={styles.modalActions}>
            <PrimaryButton
              disabled={linkPending}
              label="취소"
              onPress={closeLink}
              size="compact"
              style={styles.modalActionButton}
              variant="secondary"
            />
            <PrimaryButton
              disabled={!canSubmitLink}
              label="연결"
              loading={linkPending}
              onPress={() => {
                void submitLink();
              }}
              size="compact"
              style={styles.modalActionButton}
              variant="primary"
            />
          </View>
        }
        onClose={closeLink}
        presentation="dialog"
        subtitle={`${linkTarget?.name ?? ""}과 같은 캐릭터인지 확인한 뒤 연결해 주세요.`}
        title="새 HOF ID 연결"
        visible={linkTarget != null}
      >
        <FormField error={linkError} label="새 HOF 캐릭터 ID" hint="HOF 캐릭터 목록에 표시되는 ID를 입력하세요. 예) 202">
          <ThemedTextInput
            autoCapitalize="none"
            autoCorrect={false}
            editable={!linkPending}
            onChangeText={(value) => {
              setNewHofCharacterId(value);
              setLinkError(null);
            }}
            onSubmitEditing={() => { void submitLink(); }}
            returnKeyType="done"
            value={newHofCharacterId}
          />
        </FormField>
      </AppModal>
      <AppModal
        footer={
          <View style={styles.modalActions}>
            <PrimaryButton
              label="취소"
              onPress={() => setCopySource(null)}
              size="compact"
              style={styles.modalActionButton}
              variant="secondary"
            />
          </View>
        }
        onClose={() => setCopySource(null)}
        presentation="dialog"
        subtitle={`${copySource?.name ?? ""}의 설정을 복사할 사용 중 캐릭터를 선택해 주세요.`}
        title="설정을 받을 캐릭터"
        visible={copySource != null}
      >
        <ThemedTextInput
          accessibilityLabel="대상 캐릭터 검색"
          onChangeText={setCopyQuery}
          placeholder="이름·직업 검색"
          value={copyQuery}
        />
        <FlatList
          data={copyTargets}
          keyExtractor={(target) => String(target.id)}
          keyboardShouldPersistTaps="handled"
          initialNumToRender={12}
          windowSize={7}
          style={styles.targetList}
          ItemSeparatorComponent={ListItemSeparator}
          renderItem={({ item: target }) => (
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const source = copySource;
                setCopySource(null);
                if (source) {
                  returnTo.current = { characterId: source.id, offset: currentOffset.current, index: orderedCharacters.findIndex((item) => item.id === source.id) };
                  restoringFocus.current = false;
                  Keyboard.dismiss();
                  void characterHub.actions.openTransfer(source, target);
                }
              }}
              style={({ pressed }) => [styles.targetRow, pressed && styles.rowPressed]}
            >
              <Text style={styles.name}>{target.name}</Text>
              <Text style={styles.meta}>
                {formatCharacterLevel(target)} · {target.job}
              </Text>
            </Pressable>
          )}
          ListEmptyComponent={
            <Text style={styles.modalText}>선택할 캐릭터가 없습니다.</Text>
          }
        />
      </AppModal>
    </View>
  );
}

type CharacterRowProps = {
  characterId: number;
  imageUrl: string | null;
  name: string;
  levelText: string;
  job: string;
  lifecycle: "ACTIVE" | "MISSING" | "ARCHIVED";
  onPressCharacter: (characterId: number) => void;
  onRowRef: (id: number, node: View | null) => void;
  onArchive: (characterId: number) => void;
  onRestore: (characterId: number) => void;
  restoring?: boolean;
  restoreDisabled?: boolean;
  onDelete: (characterId: number) => void;
  onLink: (characterId: number) => void;
  onCopy: (characterId: number) => void;
};

/**
 * 캐릭터 목록의 한 줄이다.
 *
 * memo로 감싸서 SSE 동기화 중 다른 캐릭터가 추가되어도 변경되지 않은 row 렌더링을 줄인다.
 */
const CharacterRow = memo(function CharacterRow({
  characterId,
  imageUrl,
  name,
  levelText,
  job,
  lifecycle,
  onPressCharacter,
  onRowRef,
  onArchive,
  onRestore,
  restoring = false,
  restoreDisabled = false,
  onDelete,
  onLink,
  onCopy,
}: CharacterRowProps) {
  const normalizedImageUrl = normalizeHofAssetUrl(imageUrl);
  /**
   * 부모에게 전체 row 객체 대신 로컬 캐릭터 기록 ID를 전달한다.
   */
  const handlePress = useCallback(() => {
    onPressCharacter(characterId);
  }, [characterId, onPressCharacter]);

  return (
    <View style={styles.rowCard}>
      <Pressable
        ref={(node) => onRowRef(characterId, node)}
        accessibilityRole="button"
        accessibilityLabel={`${name}, ${levelText}, ${job}`}
        disabled={lifecycle !== "ACTIVE"}
        onPress={handlePress}
        style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
      >
        <View style={styles.avatar}>
          {normalizedImageUrl ? (
            <Image
              source={{ uri: normalizedImageUrl }}
              style={styles.avatarImage}
              resizeMode="contain"
            />
          ) : (
            <Text style={styles.avatarText}>{name.slice(0, 1)}</Text>
          )}
        </View>
        <View style={styles.rowBody}>
          <Text style={styles.name} numberOfLines={1}>
            {name}
          </Text>
          <Text style={styles.meta} numberOfLines={1}>
            {levelText} · {job}
          </Text>
        </View>
      </Pressable>
      {lifecycle !== "ACTIVE" && (
        <View style={styles.rowActions}>
          {lifecycle === "MISSING" ? (
            <>
              <PrimaryButton
                label="새 ID 연결"
                onPress={() => onLink(characterId)}
                size="compact"
                style={styles.rowAction}
                variant="secondary"
              />
              <PrimaryButton
                label="설정 복사"
                onPress={() => onCopy(characterId)}
                size="compact"
                style={styles.rowAction}
                variant="secondary"
              />
              <PrimaryButton
                label="보관"
                onPress={() => onArchive(characterId)}
                size="compact"
                style={styles.rowAction}
                variant="secondary"
              />
            </>
          ) : (
            <>
              <PrimaryButton
                label="설정 복사"
                onPress={() => onCopy(characterId)}
                size="compact"
                style={styles.rowAction}
                variant="secondary"
              />
              <PrimaryButton
                disabled={restoreDisabled}
                label={restoring ? "복원 중…" : "복원"}
                loading={restoring}
                onPress={() => onRestore(characterId)}
                size="compact"
                style={styles.rowAction}
                variant="secondary"
              />
              <PrimaryButton
                label="영구 삭제"
                onPress={() => onDelete(characterId)}
                size="compact"
                style={styles.rowAction}
                variant="danger"
              />
            </>
          )}
        </View>
      )}
    </View>
  );
});

/**
 * 캐릭터 목록의 행 사이 간격을 책임지는 작은 컴포넌트다.
 */
function ListItemSeparator() {
  return <View style={styles.itemSeparator} />;
}

const styles = StyleSheet.create({
  list: {
    flex: 1,
  },
  listContent: {
    paddingBottom: theme.spacing.xl,
  },
  lifecycleTabs: {
    marginBottom: theme.spacing.sm,
  },
  search: {
    marginBottom: theme.spacing.sm,
  },
  itemSeparator: {
    height: theme.layout.rowGap,
  },
  row: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
    minWidth: theme.control.touch,
  },
  rowCard: {
    gap: theme.spacing.xs,
  },
  rowActions: {
    flexDirection: "row",
    gap: theme.spacing.xs,
  },
  rowAction: {
    flex: 1,
  },
  modalText: {
    fontSize: theme.fontSize.body,
    color: theme.colors.textMuted,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
  linkCard: {
    maxHeight: "90%",
  },
  modalActions: {
    flex: 1,
    flexDirection: "row",
    gap: theme.spacing.sm,
  },
  modalActionButton: {
    flex: 1,
  },
  targetList: {
    maxHeight: 360,
  },
  targetRow: {
    minHeight: theme.control.touch,
    justifyContent: "center",
    gap: theme.spacing.hairline,
    paddingHorizontal: theme.spacing.lg,
    paddingVertical: theme.spacing.xs,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    minWidth: theme.control.touch,
  },
  rowPressed: {
    backgroundColor: theme.colors.surfacePressed,
  },
  avatar: {
    width: theme.icon.avatar,
    height: theme.icon.avatar,
    borderRadius: theme.radius.sm,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    overflow: "hidden",
  },
  avatarText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  avatarImage: {
    width: theme.icon.avatar,
    height: theme.icon.avatar,
    borderRadius: theme.radius.sm,
  },
  rowBody: {
    flex: 1,
    minWidth: 0,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: theme.spacing.sm,
  },
  name: {
    minWidth: 0,
    flex: 1,
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  meta: {
    maxWidth: "48%",
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
    textAlign: "right",
  },
  empty: {
    flex: 1,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    padding: theme.spacing.lg,
    gap: theme.spacing.xs,
  },
  emptyTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  emptyText: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
  },
});
