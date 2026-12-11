import Module from 'node:module';
import React from 'react';
import type { AlertButton } from 'react-native';

const storage = new Map<string, string>();
const subscription = () => ({ remove() {} });
const pressable = (props: Record<string, unknown> & { children?: React.ReactNode; disabled?: boolean; accessibilityState?: object }) =>
  React.createElement('Pressable', {
    ...props,
    accessible: props.accessible ?? true,
    accessibilityState: { disabled: props.disabled, ...props.accessibilityState },
  }, props.children);

function scrollView({ ref, children, ...props }: Record<string, unknown> & { ref?: React.Ref<{ scrollTo: () => void }>; children?: React.ReactNode }) {
  React.useImperativeHandle(ref, () => ({ scrollTo() {} }), []);
  return React.createElement('ScrollView', props, children);
}

function flatList<T>({ data, keyExtractor, renderItem, ListHeaderComponent, ListFooterComponent, ListEmptyComponent }: {
  data: T[];
  keyExtractor: (item: T, index: number) => string;
  renderItem: (info: { item: T; index: number }) => React.ReactNode;
  ListHeaderComponent?: React.ReactNode;
  ListFooterComponent?: React.ReactNode;
  ListEmptyComponent?: React.ReactNode;
}) {
  return React.createElement('ScrollView', null, ListHeaderComponent,
    data.length === 0 ? ListEmptyComponent : data.map((item, index) =>
      React.createElement(React.Fragment, { key: keyExtractor(item, index) }, renderItem({ item, index }))),
    ListFooterComponent);
}

export class DeviceFile {
  static async downloadFileAsync(_url: string, destination: DeviceFile) {
    destination.create();
    return destination;
  }

  exists = false;
  readonly uri: string;
  readonly contentUri: string;

  constructor(directory: string, name: string) {
    this.uri = `${directory}${name}`;
    this.contentUri = `content://scenario/${name}`;
  }

  create() { this.exists = true; }
  delete() { this.exists = false; }
}
const appStateListeners = new Set<(state: string) => void>();
export const appState = {
  currentState: 'active',
  addEventListener: (_type: string, listener: (state: string) => void) => {
    appStateListeners.add(listener);
    return { remove() { appStateListeners.delete(listener); } };
  },
  emit(nextState: string) {
    appState.currentState = nextState;
    for (const listener of [...appStateListeners]) listener(nextState);
  },
};
export const platform = {
  OS: 'android',
  select: (values: { android?: unknown; default?: unknown }) => values.android ?? values.default,
};
export const installer = { startActivityAsync: async (_action: string, _options: object) => ({ resultCode: 0 }) };
export const backHandler = { addEventListener: subscription, exitApp() {} };
export const application = { nativeBuildVersion: '46' };
export const deviceAlert = { alert(_title: string, _message?: string, _buttons?: AlertButton[]) {} };

// Node에서 기기 API를 대체하고 화면과 HTTP 클라이언트는 앱 진입점에서 불러온다.
const nativeModules: Record<string, unknown> = {
  'react-native': {
    View: 'View', Text: 'Text', TextInput: 'TextInput', ScrollView: scrollView, Pressable: pressable,
    Alert: deviceAlert,
    Keyboard: { dismiss() {} },
    ActivityIndicator: 'ActivityIndicator', KeyboardAvoidingView: 'KeyboardAvoidingView', Switch: 'Switch',
    FlatList: flatList, findNodeHandle: () => null,
    Modal: (props: { visible?: boolean; children?: React.ReactNode }) =>
      props.visible === false ? null : React.createElement('Modal', props, props.children),
    Platform: platform,
    StyleSheet: {
      create: <T,>(styles: T) => styles,
      flatten: (style: unknown) => Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity).filter(Boolean)) : style,
    },
    AppState: appState,
    BackHandler: backHandler,
  },
  'react-native-safe-area-context': {
    SafeAreaProvider: 'View', SafeAreaView: 'View', useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  },
  'react-native-gesture-handler': { GestureHandlerRootView: 'View', GestureDetector: 'View' },
  'react-native-gesture-handler/ReanimatedSwipeable': 'View',
  'react-native-draggable-flatlist': { __esModule: true, default: 'FlatList', NestableScrollContainer: 'ScrollView' },
  'lucide-react-native': new Proxy({}, { get: () => 'Icon' }),
  'expo-image': { Image: 'Image' },
  'expo-clipboard': {},
  'expo-status-bar': { StatusBar: 'StatusBar' },
  'expo-application': application,
  'expo-file-system': { File: DeviceFile, Paths: { cache: 'file:///cache/' } },
  'expo-intent-launcher': installer,
  'expo-secure-store': {
    isAvailableAsync: async () => true,
    getItemAsync: async (key: string) => storage.get(key) ?? null,
    setItemAsync: async (key: string, value: string) => { storage.set(key, value); },
    deleteItemAsync: async (key: string) => { storage.delete(key); },
  },
};

function loadApp() {
  type Loader = (request: string, parent: NodeModule | undefined, isMain: boolean) => unknown;
  const modules = Module as unknown as { _load: Loader };
  const originalLoad = modules._load;
  const nativeStorage = require.resolve('../../main/platform/tokenStorage.native.ts');
  const previousUrl = process.env.EXPO_PUBLIC_HOF_BACKEND_URL;
  process.env.EXPO_PUBLIC_HOF_BACKEND_URL = 'https://backend.test';
  modules._load = (request, parent, isMain) => {
    if (Object.hasOwn(nativeModules, request)) return nativeModules[request];
    if (/\.(gif|png)$/.test(request)) return 1;
    if (request.replaceAll('\\', '/').endsWith('/platform/tokenStorage')) {
      return originalLoad(nativeStorage, parent, isMain);
    }
    return originalLoad(request, parent, isMain);
  };
  try {
    const ui = require('@testing-library/react-native/pure') as typeof import('@testing-library/react-native/pure');
    const { default: App } = require('../../main/App') as typeof import('../../main/App');
    const { TownTabScreen } = require('../../main/screens/TownTabScreen') as typeof import('../../main/screens/TownTabScreen');
    const { createTownApi } = require('../../main/features/town/api/townApi') as typeof import('../../main/features/town/api/townApi');
    const { refreshTokenStorage } = require(nativeStorage) as typeof import('../../main/platform/tokenStorage.native');
    const runtime = require('../../main/services/appRuntime') as typeof import('../../main/services/appRuntime');
    const { BackendApiClient } = require('../../main/services/backendApi') as typeof import('../../main/services/backendApi');
    const { RequiredUpdateGate } = require('../../main/features/update/RequiredUpdateGate') as typeof import('../../main/features/update/RequiredUpdateGate');
    return { ui, App, TownTabScreen, createTownApi, refreshTokenStorage, api: runtime.getAppBackendApiClient(), BackendApiClient, RequiredUpdateGate };
  } finally {
    modules._load = originalLoad;
    if (previousUrl === undefined) delete process.env.EXPO_PUBLIC_HOF_BACKEND_URL;
    else process.env.EXPO_PUBLIC_HOF_BACKEND_URL = previousUrl;
  }
}

export const { ui, App, TownTabScreen, createTownApi, refreshTokenStorage, api, BackendApiClient, RequiredUpdateGate } = loadApp();
