import type { AutomationConvergenceActionKind } from '../types/api';

export function convergenceActionLabel(value: AutomationConvergenceActionKind) {
  return ({ QUEST_ACCEPT: '퀘스트 수락', QUEST_CLAIM: '퀘스트 보상', QUEST_BATTLE: '퀘스트 전투', HOME_ACCEPT: '자택 퀘스트 수락', HOME_CLAIM: '자택 퀘스트 완료', MAP_BATTLE: '전투 맵 실행', ADVENTURE_BATTLE: '모험 맵 전투', UNION_BATTLE: '유니온 전투', FISHING_START: '낚시 시작', FISHING_CATCH: '낚기', FISHING_OBSTRUCTION_BATTLE: '낚시 방해 전투', RAID_RESET: '레이드 리셋', RAID_REGISTER: '레이드 등록', RAID_START: '레이드 시작', RAID_REWARD: '레이드 보상', RAID_REFRESH: '레이드 상태 갱신', RAID_BATTLE: '레이드 전투', RAID_CYCLE_ABORT: '레이드 사이클 종료' } as const)[value];
}
