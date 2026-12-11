import { useState } from 'react';
import { Platform, type BlurEvent, type NativeSyntheticEvent } from 'react-native';

import { shouldIgnoreImeSubmit } from './imeSubmit';
import { theme } from '../styles/theme';

export function installWebFocusStyles() {
  if (Platform.OS !== 'web' || typeof document === 'undefined') return;
  const style = document.createElement('style');
  style.textContent = `
    body :is(button, a[href], input, select, textarea, [tabindex]:not([role="none"])):focus-visible {
      outline: 2px solid ${theme.colors.primaryInk};
      outline-offset: -2px;
    }
  `;
  document.head.append(style);
}

/** 웹에서 탭에 한 번 진입하고, 방향키로 이동한 뒤 Enter/Space로 선택한다. */
export function useRovingWebFocus(selectedIndex: number, onSelect: (index: number) => void) {
  const [focusedIndex, setFocusedIndex] = useState<number | null>(null);
  const isWeb = Platform.OS === 'web';

  function onBlur(event: BlurEvent) {
    if (event.currentTarget instanceof HTMLElement && event.nativeEvent instanceof FocusEvent
      && event.nativeEvent.relatedTarget instanceof Node
      && event.currentTarget.contains(event.nativeEvent.relatedTarget)) return;
    setFocusedIndex(null);
  }

  function itemProps(index: number, role: 'tab' | 'button', disabled = false) {
    if (!isWeb) return {};
    const tabIndex: 0 | -1 = !disabled && index === (focusedIndex ?? selectedIndex) ? 0 : -1;
    return {
      tabIndex,
      onFocus: () => setFocusedIndex(index),
      onKeyDown: (event: NativeSyntheticEvent<KeyboardEvent>) => {
        const { key, altKey, ctrlKey, metaKey, repeat } = event.nativeEvent;
        if (shouldIgnoreImeSubmit(event)) {
          if (key === 'Enter' || key === ' ') event.preventDefault();
          return;
        }
        if (disabled || altKey || ctrlKey || metaKey) return;
        if (role === 'tab' && key === ' ') {
          event.preventDefault();
          if (!repeat) onSelect(index);
          return;
        }

        const item = event.currentTarget;
        if (!(item instanceof HTMLElement) || !item.parentElement) return;
        const items = Array.from(item.parentElement.children);
        let targetIndex: number;
        switch (key) {
          case 'ArrowLeft':
            targetIndex = (index - 1 + items.length) % items.length;
            break;
          case 'ArrowRight':
            targetIndex = (index + 1) % items.length;
            break;
          case 'Home':
            targetIndex = 0;
            break;
          case 'End':
            targetIndex = items.length - 1;
            break;
          default:
            return;
        }
        event.preventDefault();
        const target = items[targetIndex];
        if (target instanceof HTMLElement) {
          setFocusedIndex(targetIndex);
          target.focus();
        }
      },
    };
  }

  return { itemProps, groupProps: isWeb ? { onBlur } : {} };
}
