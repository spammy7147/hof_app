import { Check } from "lucide-react-native";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from "react-native";
import { useConfirmedAction } from '../../../components/useConfirmedAction';
import { AppAlert as Alert } from '../../../platform/AppAlert';
import {
  NestableDraggableFlatList,
  type RenderItemParams,
} from "react-native-draggable-flatlist";
import type { HofCharacterPatternOption } from "../../../types/api";
import { theme } from "../../../styles/theme";
import { AppModal } from "../../../components/AppModal";
import { FixedBottomAction } from "../../../components/FixedBottomAction";
import { ScreenHeader } from "../../../components/ScreenHeader";
import type { CharacterManagementHubResource } from "../../../domain/characterManagementHubModule";

type Row = { key: string; judge: string; quantity: string; skill: string };
const GUARD_OPTIONS = [
  "always",
  "never",
  "life25",
  "life50",
  "life75",
  "prob25",
  "prpb50",
  "prob75",
];
export function CharacterPatternScreen({
  characterHub,
  onImportSettings,
}: {
  characterHub: CharacterManagementHubResource;
  onImportSettings?: () => void;
}) {
  const detail = characterHub.detail!;
  const savePattern = characterHub.actions.savePattern;
  const onLoadSaved = characterHub.actions.loadSavedPattern;
  const onDeleteSaved = characterHub.actions.deleteSavedPattern;
  const { confirm: confirmSlotAction, pending: deletingSlot } = useConfirmedAction();
  const onBeginEdit = characterHub.actions.beginPatternEdit;
  const initial = useMemo<Row[]>(
    () =>
      detail.actionPatterns.map((row, index) => ({
        key: `server-${index}`,
        judge: row.judge,
        quantity: row.quantity,
        skill: row.skill,
      })),
    [detail.actionPatterns],
  );
  const [rows, setRows] = useState(initial);
  const [selected, setSelected] = useState(0);
  const [picker, setPicker] = useState<{
    index: number;
    type: "CONDITION" | "SKILL";
  } | null>(null);
  const [position, setPosition] = useState(
    detail.positionGuard.selectedPosition,
  );
  const [guard, setGuard] = useState(detail.positionGuard.guardValue);
  const [slotsOpen, setSlotsOpen] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [commitOpen, setCommitOpen] = useState(false);
  const [standaloneSaveOpen, setStandaloneSaveOpen] = useState(false);
  const [alsoSave, setAlsoSave] = useState(false);
  const [slotName, setSlotName] = useState("");
  const [pendingSlot, setPendingSlot] = useState<string | null>(null);
  const visibleConflict = characterHub.patternConflict;
  const dismissConflict = characterHub.actions.dismissPatternConflict;
  const { pending, appliedVersion } = characterHub.patternOperation;
  const [inputError, setInputError] = useState<string | null>(null);
  const [automationPauseNotice, setAutomationPauseNotice] = useState(false);
  const rowKey = useRef(0);
  const pauseRequested = useRef(false);
  const keepDraft = useRef(false);
  const returnToSlots = useRef(false);
  const applied = useRef({ characterId: detail.id, version: appliedVersion });
  const base = useRef({
    rows: detail.actionPatterns.map(({ judge, quantity, skill }) => ({ judge, quantity, skill })),
    position: detail.positionGuard.selectedPosition,
    guard: detail.positionGuard.guardValue,
  });
  const capacity = initial.length;
  useEffect(() => {
    const explicitChange = applied.current.characterId !== detail.id || applied.current.version !== appliedVersion;
    if (keepDraft.current && !explicitChange) return;
    if (explicitChange) {
      setSlotsOpen(applied.current.characterId === detail.id && returnToSlots.current);
      returnToSlots.current = false;
    }
    applied.current = { characterId: detail.id, version: appliedVersion };
    keepDraft.current = false;
    setInputError(null);
    base.current = {
      rows: initial.map(({ judge, quantity, skill }) => ({ judge, quantity, skill })),
      position: detail.positionGuard.selectedPosition,
      guard: detail.positionGuard.guardValue,
    };
    setRows(initial);
    setSelected(0);
    setPosition(detail.positionGuard.selectedPosition);
    setGuard(detail.positionGuard.guardValue);
    setPendingSlot(null);
    setSlotName("");
    setSetupOpen(false);
    setCommitOpen(false);
    setStandaloneSaveOpen(false);
    setAlsoSave(false);
    setAutomationPauseNotice(false);
    pauseRequested.current = false;
  }, [detail.id, detail.positionGuard, initial, appliedVersion]);
  const beginEdit = () => {
    keepDraft.current = true;
    if (pauseRequested.current) return;
    pauseRequested.current = true;
    if (onBeginEdit) {
      setAutomationPauseNotice(true);
      void onBeginEdit();
    }
  };
  const closeCommit = () => {
    returnToSlots.current = false;
    setCommitOpen(false);
  };
  const changeSlotName = (value: string) => {
    if (pending) return;
    keepDraft.current = true;
    setSlotName(value);
  };
  const conditionOptions = (detail.patternOptions ?? []).filter(
    (option) => option.type === "CONDITION",
  );
  const skillOptions = (detail.patternOptions ?? []).filter(
    (option) => option.type === "SKILL",
  );
  const newDefaultRow = (): Row => ({
    key: `draft-${rowKey.current++}`,
    judge: conditionOptions[0]?.value ?? "",
    quantity: "0",
    skill: skillOptions[0]?.value ?? "",
  });
  const label = (type: "CONDITION" | "SKILL", value: string) =>
    detail.patternOptions?.find(
      (item) => item.type === type && item.value === value,
    )?.label ?? value;
  const update = (index: number, patch: Partial<Row>) => {
    if (pending) return;
    setInputError(null);
    beginEdit();
    setRows((current) =>
      current.map((row, rowIndex) =>
        rowIndex === index ? { ...row, ...patch } : row,
      ),
    );
  };
  const add = () => {
    if (pending) return;
    if (rows.length <= capacity) {
      beginEdit();
      setRows((current) => [
        ...current.slice(0, selected),
        newDefaultRow(),
        ...current.slice(selected),
      ]);
    }
  };
  const remove = () => {
    if (pending) return;
    beginEdit();
    setRows((current) => {
      const next = current.filter((_, index) => index !== selected);
      while (next.length < capacity) next.push(newDefaultRow());
      setSelected(Math.min(selected, next.length - 1));
      return next;
    });
  };
  const settingRows = (values: Row[]) =>
    values.map(({ judge, quantity, skill }) => ({ judge, quantity, skill }));
  const apply = async (
    slotAction: "NONE" | "SAVE_EMPTY" | "REPLACE" = "NONE",
    targetSlotCode?: string,
    name?: string,
  ) => {
    if (pending) return;
    const invalidRow = rows.findIndex((row) => !/^-?\d+$/.test(row.quantity)
      || Number(row.quantity) < -2147483648 || Number(row.quantity) > 2147483647);
    if (invalidRow >= 0) {
      setInputError(`${invalidRow + 1}번 행 기준값을 정수로 입력해 주세요.`);
      return;
    }
    setInputError(null);
    keepDraft.current = true;
    if (slotAction !== 'NONE') {
      setPendingSlot(targetSlotCode ?? null);
      setSlotName(name ?? '');
    }
    await savePattern?.({
      base: base.current,
      draft: {
        rows: settingRows(rows),
        position,
        guard,
      },
      slotAction,
      targetSlotCode,
      slotName: name,
    });
  };
  const dirty =
    JSON.stringify(settingRows(rows)) !==
      JSON.stringify(base.current.rows) ||
    position !== base.current.position ||
    guard !== base.current.guard;
  const feedback = inputError ? (
    <Text accessibilityRole="alert" style={styles.warning}>{inputError}</Text>
  ) : <PatternFeedback characterHub={characterHub} />;
  const loadedSlotCount = detail.patternSlots.filter((slot) => slot.canLoad).length;
  const emptySlotCount = detail.patternSlots.length - loadedSlotCount;
  return (
    <View style={styles.screen}>
      {!commitOpen && !standaloneSaveOpen && !slotsOpen && feedback}
      <View style={styles.quickRow}>
        <Pressable accessibilityRole="button" onPress={() => setSlotsOpen(true)} style={styles.savedBar}>
          <View style={styles.savedCopy}>
            <Text style={styles.savedTitle}>저장 패턴</Text>
            <Text style={styles.savedValue}>{loadedSlotCount}개{emptySlotCount > 0 ? ` · 빈 슬롯 ${emptySlotCount}개` : ""}</Text>
          </View>
          <Text style={styles.chevron}>›</Text>
        </Pressable>
        {onImportSettings && (
          <Pressable accessibilityRole="button" disabled={pending} onPress={onImportSettings} style={styles.importButton}>
            <Text style={styles.importText}>다른 캐릭터{`\n`}가져오기</Text>
          </Pressable>
        )}
      </View>
      <Pressable accessibilityRole="button" disabled={pending} onPress={() => setSetupOpen(true)} style={styles.setupBar}>
        <Text style={styles.setupLabel}>위치</Text>
        <Text style={styles.setupValue}>{positionText(position)}</Text>
        <Text style={styles.setupLabel}>호위</Text>
        <Text style={[styles.setupValue, styles.guardValue]} numberOfLines={1}>{guardText(guard)}</Text>
        <Text style={styles.chevron}>›</Text>
      </Pressable>
      {automationPauseNotice && (
        <Text style={styles.pauseNotice}>
          패턴 편집을 시작해 자동화를 일시 정지했습니다. 자동화 화면에서 직접 재개해 주세요.
        </Text>
      )}
      <NestableDraggableFlatList
        scrollEnabled={false}
        data={rows}
        keyExtractor={(row) => row.key}
        onDragEnd={({ data, to }) => {
          if (pending) return;
          beginEdit();
          setRows(data);
          setSelected(to);
        }}
        renderItem={({
          item: row,
          getIndex,
          drag,
          isActive,
        }: RenderItemParams<Row>) => {
          const index = getIndex() ?? 0;
          return (
            <Pressable
              onPress={() => setSelected(index)}
              style={[
                styles.row,
                selected === index && styles.rowSelected,
                isActive && styles.dragging,
              ]}
            >
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`${index + 1}번 행 이동`}
                disabled={pending}
                onPress={() => setSelected(index)}
                onLongPress={drag}
                delayLongPress={180}
                style={styles.handle}
              >
                <Text style={styles.handleText}>≡</Text>
              </Pressable>
              <View style={styles.rowMain}>
                <Pressable
                  accessibilityLabel={`${index + 1}번 행동 조건 선택`}
                  onPress={() => setPicker({ index, type: "CONDITION" })}
                  style={styles.choice}
                >
                  <Text style={styles.choiceLabel}>조건</Text>
                  <Text style={styles.choiceText}>
                    {label("CONDITION", row.judge)}
                  </Text>
                </Pressable>
                <TextInput
                  accessibilityLabel={`${index + 1}번 기준값`}
                  editable={!pending}
                  keyboardType="number-pad"
                  value={row.quantity}
                  onChangeText={(value) =>
                    update(index, { quantity: value.replace(/[^\d-]/g, "") })
                  }
                  style={styles.quantity}
                />
                <Pressable
                  accessibilityLabel={`${index + 1}번 실행 스킬 선택`}
                  onPress={() => setPicker({ index, type: "SKILL" })}
                  style={styles.choice}
                >
                  <Text style={styles.choiceLabel}>스킬</Text>
                  <Text style={styles.choiceText}>
                    {label("SKILL", row.skill)}
                  </Text>
                </Pressable>
              </View>
            </Pressable>
          );
        }}
      />
      {rows.length > capacity && (
        <Text style={styles.warning}>
          추가한 행을 적용하려면 원하는 행 하나를 삭제해 주세요.
        </Text>
      )}
      <View style={styles.controls}>
        <Pressable onPress={add} style={styles.control}>
          <Text style={styles.controlText}>+ 추가</Text>
        </Pressable>
        <Pressable onPress={remove} style={styles.control}>
          <Text style={styles.deleteText}>삭제</Text>
        </Pressable>
      </View>
      <FixedBottomAction>
        <Pressable
          accessibilityRole="button"
          disabled={pending || rows.length !== capacity}
          onPress={() => {
            returnToSlots.current = false;
            setCommitOpen(true);
          }}
          style={[styles.save, rows.length !== capacity && styles.disabled]}
        >
          <Text style={styles.saveText}>저장</Text>
        </Pressable>
      </FixedBottomAction>
      <PatternPicker
        visible={picker !== null}
        type={picker?.type ?? "CONDITION"}
        options={picker?.type === "SKILL" ? skillOptions : conditionOptions}
        onClose={() => setPicker(null)}
        onSelect={(value) => {
          if (picker)
            update(
              picker.index,
              picker.type === "SKILL" ? { skill: value } : { judge: value },
            );
          setPicker(null);
        }}
      />
      <AppModal
        accessibilityLabel="위치·호위 선택"
        animationType="slide"
        cardStyle={styles.sheetCard}
        onClose={() => setSetupOpen(false)}
        presentation="sheet"
        visible={setupOpen}
      >
        <PatternScrollSheet closeLabel="위치·호위 선택 닫기" onClose={() => setSetupOpen(false)}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>위치·호위 선택</Text>
          <Text style={styles.sheetNote}>선택한 위치·호위는 하단 저장 버튼을 누를 때 HOF 서버에 반영됩니다.</Text>
          <Text style={styles.sheetLabel}>위치</Text>
          <View style={styles.segmentRow}>
            {detail.positionGuard.positions.map((item) => (
              <Pill
                key={item.value}
                label={positionText(item.value)}
                active={position === item.value}
                onPress={() => { if (pending) return; beginEdit(); setPosition(item.value); }}
              />
            ))}
          </View>
          <Text style={styles.sheetLabel}>호위</Text>
          <View style={styles.guardOptions}>
            {GUARD_OPTIONS.map((value) => (
              <Pill
                key={value}
                label={guardText(value)}
                active={guard === value}
                onPress={() => { if (pending) return; beginEdit(); setGuard(value); }}
              />
            ))}
          </View>
          <View style={styles.selectionSummary}>
            <Text style={styles.sheetLabel}>선택됨</Text>
            <Text style={styles.selectionValue}>{positionText(position)} · {guardText(guard)}</Text>
          </View>
          <Pressable accessibilityRole="button" onPress={() => setSetupOpen(false)} style={styles.primarySheetButton}>
            <Text style={styles.primarySheetButtonText}>완료</Text>
          </Pressable>
        </PatternScrollSheet>
      </AppModal>

      <AppModal
        accessibilityLabel="패턴 저장"
        animationType="slide"
        cardStyle={styles.sheetCard}
        onClose={closeCommit}
        presentation="sheet"
        visible={commitOpen && !visibleConflict}
      >
        <PatternScrollSheet closeLabel="패턴 저장 취소" onClose={closeCommit}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>저장</Text>
          {feedback}
          <Text style={styles.sheetNote}>패턴 {rows.length}행을 저장한 뒤 위치·호위를 저장하고 전체 설정을 확인합니다.</Text>
          {emptySlotCount > 0 && (
            <Pressable
              accessibilityRole="checkbox"
              disabled={pending}
              accessibilityState={{ checked: alsoSave }}
              onPress={() => {
                const next = !alsoSave;
                setAlsoSave(next);
                if (next && !pendingSlot) setPendingSlot(detail.patternSlots.find((slot) => !slot.canLoad)?.slot ?? null);
              }}
              style={[styles.saveOption, alsoSave && styles.saveOptionActive]}
            >
              <View style={[styles.checkbox, alsoSave && styles.checkboxActive]}>
                <Text style={styles.checkboxText}>{alsoSave ? "✓" : ""}</Text>
              </View>
              <View style={styles.savedCopy}>
                <Text style={styles.slotName}>현재 설정 저장 후 빈 슬롯에도 보관</Text>
                <Text style={styles.sheetNote}>현재 설정을 검증한 다음 선택한 슬롯에 저장합니다.</Text>
              </View>
            </Pressable>
          )}
          {alsoSave && (
            <>
              <Text style={styles.sheetLabel}>저장할 빈 슬롯</Text>
              <View style={styles.segmentRow}>
                {detail.patternSlots.filter((slot) => !slot.canLoad).map((slot) => (
                  <Pill
                    key={slot.slot}
                    label={`빈 슬롯 ${Number(slot.slot) + 1}`}
                    active={pendingSlot === slot.slot}
                    onPress={() => { if (!pending) setPendingSlot(slot.slot); }}
                  />
                ))}
              </View>
              <TextInput
                accessibilityLabel="패턴 저장 이름"
                editable={!pending}
                maxLength={6}
                value={slotName}
                onChangeText={changeSlotName}
                placeholder="이름 · 최대 6자"
                placeholderTextColor={theme.colors.textMuted}
                style={styles.slotNameInput}
              />
            </>
          )}
          <View style={styles.controls}>
            <Pressable accessibilityRole="button" onPress={closeCommit} style={styles.control}><Text style={styles.controlText}>취소</Text></Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={pending || (alsoSave && (!pendingSlot || !slotName.trim()))}
              onPress={() => {
                void apply(alsoSave ? "SAVE_EMPTY" : "NONE", pendingSlot ?? undefined, slotName.trim() || undefined);
              }}
              style={[styles.primarySheetButton, alsoSave && (!pendingSlot || !slotName.trim()) && styles.disabled]}
            >
              <Text style={styles.primarySheetButtonText}>{alsoSave ? "저장하고 슬롯에도 보관" : "현재 설정 저장"}</Text>
            </Pressable>
          </View>
        </PatternScrollSheet>
      </AppModal>

      <AppModal
        accessibilityLabel="빈 슬롯 저장"
        animationType="slide"
        cardStyle={styles.sheetCard}
        onClose={() => setStandaloneSaveOpen(false)}
        presentation="sheet"
        visible={standaloneSaveOpen && !visibleConflict}
      >
        <PatternScrollSheet closeLabel="슬롯 저장 취소" onClose={() => setStandaloneSaveOpen(false)}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>빈 슬롯</Text>
          {feedback}
          <TextInput
            accessibilityLabel="패턴 저장 이름"
            editable={!pending}
            maxLength={6}
            value={slotName}
            onChangeText={changeSlotName}
            placeholder="이름 · 최대 6자"
            placeholderTextColor={theme.colors.textMuted}
            style={styles.slotNameInput}
          />
          <View style={styles.controls}>
            <Pressable accessibilityRole="button" onPress={() => setStandaloneSaveOpen(false)} style={styles.control}><Text style={styles.controlText}>취소</Text></Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={pending || !slotName.trim() || !pendingSlot}
              onPress={() => {
                void apply("SAVE_EMPTY", pendingSlot ?? undefined, slotName.trim());
              }}
              style={[styles.primarySheetButton, (!slotName.trim() || !pendingSlot) && styles.disabled]}
            >
              <Text style={styles.primarySheetButtonText}>저장</Text>
            </Pressable>
          </View>
        </PatternScrollSheet>
      </AppModal>

      <AppModal
        accessibilityLabel="저장 패턴"
        animationType="slide"
        cardStyle={styles.sheetCard}
        onClose={() => setSlotsOpen(false)}
        presentation="sheet"
        visible={slotsOpen}
      >
        <PatternScrollSheet closeLabel="저장 패턴 닫기" onClose={() => setSlotsOpen(false)}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>저장 패턴</Text>
          {feedback}
          {dirty && (
            <View style={styles.dirtyNotice}>
              <Text style={styles.sheetNote}>편집한 내용이 있습니다. 슬롯에 보관하거나 교체하려면 현재 설정을 먼저 저장해 주세요.</Text>
              <Pressable accessibilityRole="button" disabled={pending} onPress={() => {
                returnToSlots.current = true;
                setSlotsOpen(false);
                setCommitOpen(true);
              }} style={styles.primarySheetButton}>
                <Text style={styles.primarySheetButtonText}>현재 설정 저장으로 이동</Text>
              </Pressable>
            </View>
          )}
          {detail.patternSlots.map((slot) => (
            <View key={slot.slot} style={styles.slot}>
              <Text style={[styles.slotName, styles.slotLabel]}>
                {slot.canLoad ? slot.label : "빈 슬롯"}
              </Text>
              <View style={styles.slotActions}>
                {slot.canLoad ? (
                  <>
                    <SlotAction
                      label="불러오기"
                      disabled={pending}
                      onPress={() => {
                        const load = () => {
                          setSlotsOpen(false);
                          void onLoadSaved?.(slot.slot);
                        };
                        if (dirty) {
                          Alert.alert("저장 패턴 불러오기", "적용하지 않은 편집 내용이 있습니다. 저장 패턴을 불러올까요?", [
                            { text: "취소", style: "cancel" },
                            { text: "불러오기", onPress: load },
                          ]);
                        } else load();
                      }}
                    />
                    <SlotAction
                      label="교체"
                      disabled={pending || dirty}
                      onPress={() => {
                        Alert.alert("저장 패턴 교체", `기존 “${slot.label}” 슬롯을 삭제한 뒤 현재 서버 설정을 같은 이름으로 다시 저장합니다.`, [
                          { text: "취소", style: "cancel" },
                          { text: "교체", onPress: () => {
                            setSlotsOpen(false);
                            void apply("REPLACE", slot.slot, slot.label);
                          } },
                        ]);
                      }}
                    />
                    <SlotAction
                      danger
                      label="삭제"
                      disabled={pending || deletingSlot || !onDeleteSaved}
                      onPress={() => {
                        if (!onDeleteSaved) return;
                        confirmSlotAction({
                          title: "저장 패턴 삭제",
                          message: "“" + slot.label + "” 저장 패턴을 삭제할까요?",
                          label: "삭제",
                          destructive: true,
                        }, async () => {
                          await onDeleteSaved(slot.slot);
                        });
                      }}
                    />
                  </>
                ) : (
                  <SlotAction
                    label="저장"
                    disabled={pending || dirty}
                    onPress={() => {
                      if (pendingSlot !== slot.slot) setSlotName("");
                      setPendingSlot(slot.slot);
                      setSlotsOpen(false);
                      setStandaloneSaveOpen(true);
                    }}
                  />
                )}
              </View>
            </View>
          ))}
        </PatternScrollSheet>
      </AppModal>

      <AppModal
        accessibilityLabel="서버에서 패턴이 변경되었습니다"
        animationType="slide"
        backdropDismissible={false}
        cardStyle={styles.sheetCard}
        onClose={() => {
          dismissConflict?.();
        }}
        presentation="sheet"
        visible={visibleConflict != null}
      >
        <PatternScrollSheet closeLabel="패턴 충돌 취소" onClose={() => { dismissConflict?.(); }}>
          <Text accessibilityRole="header" style={styles.sheetTitle}>
            서버에서 패턴이 변경되었습니다
          </Text>
          <Text style={styles.warning}>
            변경된 행을 확인한 뒤 현재 초안으로 덮어쓸지 선택해 주세요.
          </Text>
          {(visibleConflict?.rowDiffs ?? []).map((diff) => (
            <View key={diff.rowNumber} style={styles.conflictCard}>
              <Text style={styles.conflictNumber}>{diff.rowNumber}행</Text>
              <Text style={styles.conflictLabel}>편집 시작 당시</Text>
              <Text style={styles.conflictRow}>
                {formatPatternRow(diff.before)}
              </Text>
              <Text style={styles.conflictLabel}>현재 서버</Text>
              <Text style={styles.conflictRow}>
                {formatPatternRow(diff.current)}
              </Text>
            </View>
          ))}
          <View style={styles.controls}>
            <Pressable
              accessibilityRole="button"
              onPress={dismissConflict}
              style={styles.control}
            >
              <Text style={styles.controlText}>취소</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              disabled={pending}
              onPress={() => {
                void characterHub.actions.resolvePatternConflict?.();
              }}
              style={[styles.control, styles.dangerControl]}
            >
              <Text style={styles.deleteText}>덮어쓰기</Text>
            </Pressable>
          </View>
        </PatternScrollSheet>
      </AppModal>
    </View>
  );
}

/** 이 화면의 긴 선택창은 본문 responder 밖에 종료 조작을 둔다. */
function PatternScrollSheet({ children, closeLabel, onClose }: { children: ReactNode; closeLabel: string; onClose: () => void }) {
  return (
    <View style={styles.scrollSheet}>
      <Pressable accessibilityRole="button" accessibilityLabel={closeLabel} onPress={onClose} style={styles.sheetClose}>
        <Text style={styles.controlText}>닫기</Text>
      </Pressable>
      <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetContent} keyboardShouldPersistTaps="handled">
        {children}
      </ScrollView>
    </View>
  );
}

function formatPatternRow(
  row: { judge: string; quantity: string; skill: string } | null,
) {
  return row ? `${row.judge} · ${row.quantity} · ${row.skill}` : "행 없음";
}

function PatternFeedback({ characterHub }: { characterHub: CharacterManagementHubResource }) {
  const { pending, result } = characterHub.patternOperation;
  const [showServer, setShowServer] = useState(false);
  if (pending) return <Text accessibilityRole="alert" style={styles.sheetNote}>패턴 변경을 처리하고 있습니다.</Text>;
  if (!result || result.type === 'Conflict') return null;
  const needsCheck = result.type === 'RefreshRequired' || result.type === 'PartiallyApplied';
  const nextStep = ({ POSITION_GUARD: '위치·호위 저장', SAVE_SLOT: '패턴 슬롯 보관' } as Record<string, string>)[result.nextStep ?? ''];
  const detail = characterHub.detail;
  return (
    <View>
      <Text accessibilityRole="alert" style={result.type === 'Completed' ? styles.sheetNote : styles.warning}>{result.message}</Text>
      {result.type === 'PartiallyApplied' && (
        <>
          <Text style={styles.sheetNote}>완료한 단계: {result.completedSteps}</Text>
          {nextStep && <Text style={styles.sheetNote}>다음 단계: {nextStep}</Text>}
        </>
      )}
      {needsCheck && (
        <Pressable accessibilityRole="button" onPress={() => {
          setShowServer(true);
          void characterHub.actions.refresh();
        }} style={styles.control}>
          <Text style={styles.controlText}>현재 서버 상태 다시 확인</Text>
        </Pressable>
      )}
      {showServer && needsCheck && detail && (
        <View>
          <Text style={styles.sheetLabel}>마지막으로 확인한 서버 설정</Text>
          <Text style={styles.sheetNote}>편집 내용은 유지됩니다. 확인만으로 변경을 다시 제출하지 않습니다.</Text>
          {characterHub.warningMessage && <Text accessibilityRole="alert" style={styles.warning}>{characterHub.warningMessage}</Text>}
          <Text style={styles.sheetNote}>{positionText(detail.positionGuard.selectedPosition)} · {guardText(detail.positionGuard.guardValue)}</Text>
          {detail.actionPatterns.map((row, index) => (
            <Text key={index} style={styles.sheetNote}>{index + 1}행 · {row.judgeText} · {row.quantity} · {row.skillText}</Text>
          ))}
        </View>
      )}
    </View>
  );
}

function positionText(value: string) {
  if (value === "front") return "전방";
  if (value === "back") return "후방";
  return value;
}

function guardText(value: string) {
  return ({
    always: "반드시 지킨다",
    never: "지키지 않는다",
    life25: "체력이 25% 이상이면 지킨다",
    life50: "체력이 50% 이상이면 지킨다",
    life75: "체력이 75% 이상이면 지킨다",
    prob25: "25% 확률로 지킨다",
    prpb50: "50% 확률로 지킨다",
    prob50: "50% 확률로 지킨다",
    prob75: "75% 확률로 지킨다",
  } as Record<string, string>)[value] ?? value;
}

function Pill({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
      onPress={onPress}
      style={[styles.pill, active && styles.pillActive]}
    >
      {active ? <Check aria-hidden color={theme.colors.primary} size={14} /> : null}
      <Text style={[styles.pillText, active && styles.pillTextActive]}>
        {label}
      </Text>
    </Pressable>
  );
}
function SlotAction({
  label,
  onPress,
  danger = false,
  disabled = false,
}: {
  label: string;
  onPress: () => void;
  danger?: boolean;
  disabled?: boolean;
}) {
  return (
    <Pressable accessibilityRole="button" disabled={disabled} onPress={onPress} style={[styles.slotTouch, disabled && styles.disabled]}>
      <Text style={danger ? styles.danger : styles.slotAction}>{label}</Text>
    </Pressable>
  );
}

type PatternPickerEntry =
  | { kind: "CATEGORY"; key: string; label: string }
  | {
      kind: "OPTION";
      key: string;
      option: HofCharacterPatternOption;
      categoryKey: string | null;
      categoryLabel: string | null;
    };

function buildPatternPickerEntries(
  type: "CONDITION" | "SKILL",
  options: HofCharacterPatternOption[],
  query: string,
): PatternPickerEntry[] {
  let categoryKey: string | null = null;
  let categoryLabel: string | null = null;
  const entries = options.map<PatternPickerEntry>((option, index) => {
    if (type === "CONDITION" && option.category?.trim()) {
      categoryKey = `category-${index}-${option.value}`;
      categoryLabel = option.label;
      return {
        kind: "CATEGORY",
        key: categoryKey,
        label: categoryLabel,
      };
    }
    return {
      kind: "OPTION",
      key: `option-${index}-${option.value}`,
      option,
      categoryKey,
      categoryLabel,
    };
  });
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return entries;
  const matchingOptions = entries.filter(
    (entry): entry is Extract<PatternPickerEntry, { kind: "OPTION" }> =>
      entry.kind === "OPTION" &&
      `${entry.option.label} ${entry.categoryLabel ?? ""}`
        .toLowerCase()
        .includes(normalizedQuery),
  );
  const matchingKeys = new Set(matchingOptions.map((entry) => entry.key));
  const matchingCategories = new Set(
    matchingOptions.flatMap((entry) =>
      entry.categoryKey ? [entry.categoryKey] : [],
    ),
  );
  return entries.filter((entry) =>
    entry.kind === "CATEGORY"
      ? matchingCategories.has(entry.key)
      : matchingKeys.has(entry.key),
  );
}

function PatternPicker({
  visible,
  type,
  options,
  onClose,
  onSelect,
}: {
  visible: boolean;
  type: "CONDITION" | "SKILL";
  options: HofCharacterPatternOption[];
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  const [query, setQuery] = useState("");
  const filtered = useMemo(
    () => buildPatternPickerEntries(type, options, query),
    [options, query, type],
  );
  const pickerTitle = type === "SKILL" ? "스킬 선택" : "조건 선택";
  return (
    <AppModal
      accessibilityLabel={pickerTitle}
      animationType="slide"
      cardStyle={styles.full}
      onClose={onClose}
      presentation="fullscreen"
      visible={visible}
    >
      <ScreenHeader
        backAccessibilityLabel="뒤로"
        onBack={onClose}
        style={styles.pickerHeader}
        title={pickerTitle}
      />
      <View style={styles.pickerBody}>
        <TextInput
          accessibilityLabel="검색"
          value={query}
          onChangeText={setQuery}
          placeholder="이름·설명 검색"
          placeholderTextColor={theme.colors.textMuted}
          style={styles.search}
        />
        <FlatList
          data={filtered}
          keyExtractor={(item) => item.key}
          renderItem={({ item }) => {
            if (item.kind === "CATEGORY") {
              return (
                <View accessibilityRole="header" style={styles.optionCategory}>
                  <Text style={styles.optionCategoryText}>{item.label}</Text>
                </View>
              );
            }
            return (
              <Pressable
                accessibilityRole="button"
                onPress={() => onSelect(item.option.value)}
                style={styles.option}
              >
                <Text style={styles.optionText}>{item.option.label}</Text>
              </Pressable>
            );
          }}
        />
      </View>
    </AppModal>
  );
}
const styles = StyleSheet.create({
  screen: { gap: theme.spacing.sm, paddingHorizontal: theme.layout.screenPadding, paddingTop: theme.spacing.sm },
  quickRow: { flexDirection: "row", gap: theme.spacing.xs },
  savedBar: {
    minHeight: theme.control.touch,
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
    backgroundColor: theme.colors.surface,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
    minWidth: theme.control.touch,
  },
  savedCopy: { flex: 1, minWidth: 0, gap: theme.spacing.hairline },
  savedTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.semibold,
  },
  savedValue: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
    fontVariant: ["tabular-nums"],
  },
  importButton: {
    width: 86,
    minHeight: theme.control.touch,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    minWidth: theme.control.touch,
  },
  importText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    fontWeight: theme.fontWeight.medium,
    lineHeight: theme.lineHeight.caption,
    textAlign: "center",
  },
  setupBar: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.xs,
    paddingHorizontal: theme.spacing.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surface,
    minWidth: theme.control.touch,
  },
  setupLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  setupValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  guardValue: { flex: 1 },
  chevron: { color: theme.colors.textMuted, fontSize: theme.fontSize.title },
  row: {
    minHeight: theme.control.input,
    flexDirection: "row",
    alignItems: "stretch",
    backgroundColor: "transparent",
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: "transparent",
    overflow: "hidden",
    marginBottom: theme.spacing.hairline,
    minWidth: theme.control.touch,
  },
  rowSelected: { backgroundColor: theme.colors.primarySoft, borderColor: theme.colors.primaryBorder },
  dragging: { opacity: 0.75, borderColor: theme.colors.primary },
  handle: { width: theme.control.touch, alignItems: "center", justifyContent: "center", minHeight: theme.control.touch, minWidth: theme.control.touch },
  handleText: { color: theme.colors.textMuted, fontSize: theme.fontSize.section },
  rowMain: { flex: 1, flexDirection: "row", gap: theme.spacing.hairline, paddingVertical: theme.spacing.hairline },
  choice: { flex: 1, justifyContent: "center", paddingHorizontal: theme.spacing.xs, minHeight: theme.control.touch, minWidth: theme.control.touch },
  choiceLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.micro,
    lineHeight: theme.lineHeight.compact,
    fontWeight: theme.fontWeight.medium,
  },
  choiceText: {
    color: theme.colors.text,
    lineHeight: theme.lineHeight.caption,
    fontSize: theme.fontSize.caption,
    fontWeight: theme.fontWeight.medium,
    marginTop: theme.spacing.hairline,
  },
  quantity: {
    width: 48,
    minHeight: theme.control.input,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    color: theme.colors.text,
    backgroundColor: theme.colors.surfaceAlt,
    fontSize: theme.fontSize.body,
    paddingVertical: 0,
    textAlign: "center",
    textAlignVertical: "center",
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
    minWidth: theme.control.touch,
  },
  warning: {
    fontSize: theme.fontSize.body,
    color: theme.colors.warning,
    fontWeight: theme.fontWeight.medium,
    lineHeight: theme.lineHeight.body,
  },
  pauseNotice: {
    fontSize: theme.fontSize.caption,
    color: theme.colors.textSecondary,
    fontWeight: theme.fontWeight.regular,
    lineHeight: theme.lineHeight.caption,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
    paddingVertical: theme.spacing.sm,
  },
  controls: { flexDirection: "row", gap: theme.spacing.xs },
  control: {
    minHeight: theme.control.touch,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surfaceAlt,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.md,
    minWidth: theme.control.touch,
  },
  dangerControl: {
    backgroundColor: theme.colors.dangerSoft,
    borderColor: theme.colors.borderSubtle,
  },
  controlText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.semibold,
  },
  deleteText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.danger,
    fontWeight: theme.fontWeight.semibold,
  },
  segmentRow: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs },
  guardOptions: { flexDirection: "row", flexWrap: "wrap", gap: theme.spacing.xs },
  pill: {
    flexDirection: "row",
    gap: theme.spacing.xs,
    minHeight: theme.control.touch,
    paddingHorizontal: theme.spacing.md,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.colors.surfaceAlt,
    minWidth: theme.control.touch,
  },
  pillActive: {
    backgroundColor: theme.colors.primarySoft,
    borderColor: theme.colors.primaryBorder,
  },
  pillText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.textMuted,
    fontWeight: theme.fontWeight.medium,
  },
  pillTextActive: {
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
  slotNameInput: {
    fontSize: theme.fontSize.body,
    minHeight: theme.control.input,
    borderRadius: theme.radius.md,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    backgroundColor: theme.colors.surfaceAlt,
    color: theme.colors.text,
    textAlign: "center",
    fontWeight: theme.fontWeight.semibold,
    minWidth: theme.control.touch,
  },
  save: {
    minHeight: theme.control.primary,
    backgroundColor: theme.colors.primaryFill,
    borderRadius: theme.radius.md,
    alignItems: "center",
    justifyContent: "center",
    minWidth: theme.control.touch,
  },
  saveText: {
    color: theme.colors.primaryInk,
    fontWeight: theme.fontWeight.semibold,
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
  },
  disabled: { opacity: 0.45 },
  sheetCard: { maxHeight: "86%" },
  scrollSheet: { flexShrink: 1, gap: theme.spacing.xs },
  sheetScroll: { flexShrink: 1, maxHeight: 440 },
  sheetClose: {
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
    alignSelf: "flex-end",
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: theme.spacing.md,
  },
  sheetContent: { paddingBottom: theme.spacing.sm, gap: theme.spacing.sm },
  sheetTitle: {
    color: theme.colors.text,
    fontSize: theme.fontSize.section,
    lineHeight: theme.lineHeight.section,
    fontWeight: theme.fontWeight.semibold,
  },
  sheetNote: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.regular,
  },
  sheetLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    marginTop: theme.spacing.xs,
  },
  dirtyNotice: { gap: theme.spacing.xs },
  selectionSummary: {
    gap: theme.spacing.hairline,
    padding: theme.spacing.sm,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
  },
  selectionValue: {
    color: theme.colors.text,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  primarySheetButton: {
    minHeight: theme.control.primary,
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.primaryFill,
    minWidth: theme.control.touch,
  },
  primarySheetButtonText: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.primaryInk,
    fontWeight: theme.fontWeight.semibold,
    textAlign: "center",
  },
  saveOption: {
    flexDirection: "row",
    alignItems: "center",
    gap: theme.spacing.sm,
    padding: theme.spacing.sm,
    borderWidth: 1,
    borderColor: theme.colors.borderSubtle,
    borderRadius: theme.radius.md,
    backgroundColor: theme.colors.surfaceAlt,
    minHeight: theme.control.touch,
    minWidth: theme.control.touch,
  },
  saveOptionActive: {
    borderColor: theme.colors.primaryBorder,
    backgroundColor: theme.colors.primarySoft,
  },
  checkbox: {
    width: 22,
    height: 22,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    borderRadius: theme.radius.sm,
  },
  checkboxActive: {
    borderColor: theme.colors.primary,
    backgroundColor: theme.colors.primaryFill,
  },
  checkboxText: {
    fontSize: theme.fontSize.body,
    color: theme.colors.primaryInk,
    fontWeight: theme.fontWeight.bold,
  },
  slot: {
    minHeight: theme.control.touch,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.md,
  },
  slotName: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    flex: 1,
    minWidth: 0,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.medium,
  },
  slotLabel: { minWidth: 48 },
  slotActions: { flexDirection: "row", flexWrap: "wrap", flexShrink: 1, gap: theme.spacing.xs, marginLeft: theme.spacing.xs },
  slotTouch: {
    width: 64,
    minHeight: theme.control.touch,
    alignItems: "center",
    justifyContent: "center",
    minWidth: theme.control.touch,
  },
  slotAction: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.primary,
    fontWeight: theme.fontWeight.semibold,
  },
  danger: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.danger,
    fontWeight: theme.fontWeight.semibold,
  },
  conflictRow: {
    fontSize: theme.fontSize.body,
    color: theme.colors.text,
    fontWeight: theme.fontWeight.regular,
    lineHeight: theme.lineHeight.body,
  },
  conflictCard: {
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    padding: theme.spacing.sm,
    gap: theme.spacing.hairline,
  },
  conflictNumber: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    color: theme.colors.warning,
    fontWeight: theme.fontWeight.semibold,
    fontVariant: ["tabular-nums"],
  },
  conflictLabel: {
    color: theme.colors.textMuted,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.medium,
    marginTop: theme.spacing.hairline,
  },
  full: {
    flex: 1,
    backgroundColor: theme.colors.background,
    padding: 0,
    gap: 0,
  },
  pickerHeader: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingVertical: theme.spacing.xs,
    backgroundColor: theme.colors.header,
    borderBottomWidth: 1,
    borderBottomColor: theme.colors.borderSubtle,
  },
  pickerBody: {
    flex: 1,
    minHeight: 0,
    padding: theme.layout.screenPadding,
    gap: theme.spacing.sm,
  },
  search: {
    fontSize: theme.fontSize.body,
    lineHeight: theme.lineHeight.body,
    fontWeight: theme.fontWeight.regular,
    minHeight: theme.control.input,
    color: theme.colors.text,
    borderWidth: 1,
    borderColor: theme.colors.borderDefault,
    backgroundColor: theme.colors.surfaceAlt,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.lg,
    minWidth: theme.control.touch,
  },
  option: {
    minHeight: theme.control.input,
    justifyContent: "center",
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    minWidth: theme.control.touch,
  },
  optionCategory: {
    minHeight: 34,
    justifyContent: "center",
    backgroundColor: theme.colors.warningSoft,
    borderRadius: theme.radius.md,
    paddingHorizontal: theme.spacing.sm,
    paddingVertical: theme.spacing.xs,
    marginTop: theme.spacing.xs,
    marginBottom: theme.spacing.hairline,
  },
  optionCategoryText: {
    color: theme.colors.warning,
    fontSize: theme.fontSize.caption,
    lineHeight: theme.lineHeight.caption,
    fontWeight: theme.fontWeight.semibold,
  },
  optionText: {
    color: theme.colors.text,
    fontSize: theme.fontSize.body,
    fontWeight: theme.fontWeight.regular,
    lineHeight: theme.lineHeight.body,
  },
});
