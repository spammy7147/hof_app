import Module from 'node:module';
import React from 'react';

type PressableProps = Record<string, unknown> & {
  children?: React.ReactNode;
  disabled?: boolean;
  accessibilityState?: Record<string, unknown>;
  ref?: React.Ref<unknown>;
};

type FlatListProps<T> = {
  data?: T[];
  renderItem?: (info: { item: T; index: number }) => React.ReactNode;
  keyExtractor?: (item: T, index: number) => string;
  ListEmptyComponent?: React.ReactNode;
  ListHeaderComponent?: React.ReactNode;
  ListFooterComponent?: React.ReactNode;
  ref?: React.Ref<{ scrollToOffset: () => void; scrollToIndex: () => void }>;
};

type RnTestHarnessOptions = {
  platform?: 'android' | 'web';
  extraStubs?: Record<string, unknown>;
};

export const clipboardCopies: string[] = [];
export const focusedAccessibilityNodes: unknown[] = [];

const nodeHandles = new WeakMap<object, number>();
const nodesByHandle = new Map<number, unknown>();
let nextNodeHandle = 1;

function resolveNodeHandle(node: unknown): number | null {
  if (node == null || typeof node !== 'object') return null;
  let handle = nodeHandles.get(node);
  if (handle == null) {
    handle = nextNodeHandle++;
    nodeHandles.set(node, handle);
    nodesByHandle.set(handle, node);
  }
  return handle;
}

const pressable = (props: PressableProps) =>
  React.createElement(
    'Pressable',
    {
      ...props,
      accessible: props.accessible ?? true,
      accessibilityState: { disabled: props.disabled, ...props.accessibilityState },
    },
    props.children,
  );

function flatList<T>({
  data = [],
  keyExtractor,
  renderItem,
  ListHeaderComponent,
  ListFooterComponent,
  ListEmptyComponent,
  ref,
}: FlatListProps<T>) {
  React.useImperativeHandle(ref, () => ({
    scrollToOffset() {},
    scrollToIndex() {},
  }), []);
  return React.createElement(
    'ScrollView',
    null,
    ListHeaderComponent,
    data.length === 0
      ? ListEmptyComponent
      : data.map((item, index) =>
          React.createElement(
            React.Fragment,
            { key: keyExtractor ? keyExtractor(item, index) : String(index) },
            renderItem?.({ item, index }),
          ),
        ),
    ListFooterComponent,
  );
}

/**
 * 컴포넌트 단위 테스트에서 공통으로 사용하는 React Native 모듈 스텁 로더다.
 */
export function loadWithRnStubs<T>(
  load: (ui: typeof import('@testing-library/react-native/pure')) => T,
  options: RnTestHarnessOptions = {},
): { ui: typeof import('@testing-library/react-native/pure') } & T {
  const platform = options.platform ?? 'android';
  const stubModules: Record<string, unknown> = {
    'react-native': {
      View: 'View',
      Text: 'Text',
      TextInput: 'TextInput',
      ScrollView: 'ScrollView',
      Image: 'Image',
      FlatList: flatList,
      Pressable: pressable,
      Switch: 'Switch',
      ActivityIndicator: 'ActivityIndicator',
      KeyboardAvoidingView: 'KeyboardAvoidingView',
      Keyboard: { dismiss: () => undefined },
      Alert: { alert: () => undefined },
      Linking: { openURL: async () => undefined },
      findNodeHandle: resolveNodeHandle,
      AccessibilityInfo: {
        setAccessibilityFocus: (handle: number) => {
          focusedAccessibilityNodes.push(nodesByHandle.get(handle) ?? handle);
        },
      },
      UIManager: {
        focus: (node: unknown) => {
          focusedAccessibilityNodes.push(node);
        },
      },
      Modal: (props: { visible?: boolean; children?: React.ReactNode }) =>
        props.visible === false ? null : React.createElement('Modal', props, props.children),
      Platform: {
        OS: platform,
        select: (values: Record<string, unknown>) => values[platform] ?? values.default,
      },
      StyleSheet: {
        hairlineWidth: 1,
        absoluteFill: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
        create: <S,>(styles: S) => styles,
        flatten: (style: unknown) =>
          Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : style,
      },
    },
    'react-native-safe-area-context': {
      SafeAreaProvider: 'View',
      SafeAreaView: 'View',
      useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
    },
    'react-native-draggable-flatlist': {
      NestableScrollContainer: 'ScrollView',
    },
    'lucide-react-native': new Proxy({}, { get: () => 'Icon' }),
    'expo-clipboard': {
      setStringAsync: async (value: string) => {
        clipboardCopies.push(value);
        return true;
      },
    },
    ...options.extraStubs,
  };

  type Loader = (request: string, parent: NodeModule | undefined, isMain: boolean) => unknown;
  const modules = Module as unknown as { _load: Loader };
  const originalLoad = modules._load;
  modules._load = (request, parent, isMain) => {
    if (Object.hasOwn(stubModules, request)) return stubModules[request];
    return originalLoad(request, parent, isMain);
  };
  try {
    const ui = require('@testing-library/react-native/pure') as typeof import('@testing-library/react-native/pure');
    return { ui, ...load(ui) };
  } finally {
    modules._load = originalLoad;
  }
}

export function resetRnTestHarness(): void {
  clipboardCopies.length = 0;
  focusedAccessibilityNodes.length = 0;
}
