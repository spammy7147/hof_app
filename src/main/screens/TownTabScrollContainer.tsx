import { useRef, useState } from 'react';
import { ScrollView, View, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

import { scrollFocusedInputIntoView } from '../components/keyboardAwareScroll';
import type { PartyPresetCatalogResource } from '../domain/partyPresetCatalogModule';
import type { TownMenuId } from '../domain/townMenus';
import type { ManualBattleResource } from '../features/battle/useBattleResource';
import type { TownApi } from '../features/town/api/townApi';
import { theme } from '../styles/theme';
import type { FishingBattleTarget, HofCharacter } from '../types/api';
import { TownTabScreen } from './TownTabScreen';

/** 마을 목록의 외부 ScrollView 위치를 상세 전환 동안 보존한다. */
export function TownTabScrollContainer({ townApi, funds, resolveCaptcha, onOpenFishingBattle, characters, partyPresetCatalog, battle, onDetailOpenChange }: {
  townApi?: TownApi;
  funds?: number | null;
  resolveCaptcha?: () => Promise<void>;
  onOpenFishingBattle?: (target: FishingBattleTarget) => void;
  characters?: HofCharacter[];
  partyPresetCatalog?: PartyPresetCatalogResource;
  battle?: ManualBattleResource;
  onDetailOpenChange?: (open: boolean) => void;
} = {}) {
  const scrollRef = useRef<ScrollView>(null);
  const currentOffset = useRef(0);
  const capturedListOffset = useRef(0);
  const restoreAfterLayout = useRef(false);
  const [menuId, setMenuId] = useState<TownMenuId | null>(null);
  const [detailOpen, setDetailOpen] = useState(false);

  function handleScroll(event: NativeSyntheticEvent<NativeScrollEvent>) {
    currentOffset.current = event.nativeEvent.contentOffset.y;
  }

  return (
    <View accessibilityLabel="마을 탭 컨테이너" style={styles.scroller}>
      <TownTabScreen
        townApi={townApi}
        funds={funds}
        resolveCaptcha={resolveCaptcha}
        onOpenFishingBattle={onOpenFishingBattle}
        characters={characters}
        partyPresetCatalog={partyPresetCatalog}
        battle={battle}
        controlledMenuId={menuId}
        controlledDetailOpen={detailOpen}
        onDetailStateChange={(nextMenuId, open) => {
          if (!open) restoreAfterLayout.current = true;
          setMenuId(nextMenuId);
          setDetailOpen(open);
          onDetailOpenChange?.(open);
        }}
        onCaptureListScroll={() => { capturedListOffset.current = currentOffset.current; }}
        onRestoreListScroll={() => {
          scrollRef.current?.scrollTo({ animated: false, y: capturedListOffset.current });
        }}
        renderContent={(content, virtualized) => (virtualized ? (
          <View accessibilityLabel="마을 가상 목록 화면" style={[styles.scroller, styles.virtualizedContainer]}>{content}</View>
        ) : (
          <ScrollView
            accessibilityLabel="마을 화면 스크롤"
            automaticallyAdjustKeyboardInsets
            contentContainerStyle={styles.container}
            onContentSizeChange={detailOpen ? undefined : () => {
              if (!restoreAfterLayout.current) return;
              restoreAfterLayout.current = false;
              scrollRef.current?.scrollTo({ animated: false, y: capturedListOffset.current });
            }}
            contentInsetAdjustmentBehavior="automatic"
            keyboardDismissMode="interactive"
            keyboardShouldPersistTaps="handled"
            onFocus={(event) => scrollFocusedInputIntoView(scrollRef.current, event.nativeEvent.target)}
            onScroll={handleScroll}
            ref={scrollRef}
            scrollEventThrottle={16}
            style={styles.scroller}
          >
            {content}
          </ScrollView>
        ))}
      />
    </View>
  );
}

const styles = {
  container: {
    paddingTop: theme.layout.screenPadding,
    paddingHorizontal: theme.layout.screenPadding,
    paddingBottom: theme.spacing.xxl,
    gap: theme.layout.sectionGap,
  },
  virtualizedContainer: {
    paddingHorizontal: theme.layout.screenPadding,
    paddingTop: theme.spacing.sm,
    paddingBottom: theme.spacing.sm,
    gap: theme.spacing.sm,
  },
  scroller: {
    flex: 1,
  },
} as const;
