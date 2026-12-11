import { SegmentedControl } from '../../../components/SegmentedControl';

export type AutomationMapEditorTab = 'SELECTED' | 'CATALOG';

type Props = {
  activeTab: AutomationMapEditorTab;
  compact?: boolean;
  selectedCount: number;
  onChange: (tab: AutomationMapEditorTab) => void;
};

export function AutomationMapEditorTabs({ activeTab, selectedCount, onChange }: Props) {
  return (
    <SegmentedControl
      containerRole="tablist"
      itemRole="tab"
      onChange={onChange}
      options={[
        {
          value: 'SELECTED',
          label: `선택 맵 ${selectedCount}`,
          accessibilityLabel: `선택 맵 ${selectedCount}개 탭`,
        },
        {
          value: 'CATALOG',
          label: '맵 추가',
          accessibilityLabel: '맵 추가 탭',
        },
      ]}
      value={activeTab}
    />
  );
}
