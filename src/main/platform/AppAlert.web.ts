import type { AlertButton, AlertOptions } from 'react-native';
import { theme } from '../styles/theme';

let nextId = 0;

/** 브라우저와 확장 페이지에서 실제 modal·키보드·포커스 처리는 HTML dialog가 소유한다. */
export const AppAlert = {
  alert(title: string, message?: string, buttons?: AlertButton[], options?: AlertOptions): void {
    const trigger = document.activeElement;
    const id = `app-alert-${++nextId}`;
    const choices = buttons?.length ? buttons : [{ text: '확인' }];
    const dialog = document.createElement('dialog');
    dialog.id = id;
    dialog.setAttribute('aria-labelledby', `${id}-title`);
    Object.assign(dialog.style, {
      background: theme.colors.surface, color: theme.colors.text,
      border: `1px solid ${theme.colors.border}`, borderRadius: `${theme.radius.md}px`,
      padding: `${theme.layout.cardPadding}px`, width: 'min(360px, calc(100vw - 12px))',
      boxSizing: 'border-box', maxHeight: 'calc(100dvh - 32px)', overflow: 'auto',
      fontFamily: 'system-ui, sans-serif', boxShadow: `0 16px 48px ${theme.colors.overlay}`,
    });
    const style = document.createElement('style');
    style.textContent = `#${id}::backdrop { background: ${theme.colors.overlay}; }
      #${id} button:focus-visible { outline: 2px solid ${theme.colors.primary}; outline-offset: 3px; }`;
    const heading = document.createElement('h2');
    heading.id = `${id}-title`;
    heading.textContent = title;
    Object.assign(heading.style, { margin: '0', fontSize: `${theme.fontSize.section}px`, lineHeight: '1.5' });
    dialog.append(style, heading);
    if (message) {
      const description = document.createElement('p');
      description.id = `${id}-message`;
      description.textContent = message;
      Object.assign(description.style, { margin: `${theme.spacing.md}px 0 0`, fontSize: `${theme.fontSize.body}px`, lineHeight: '1.6', whiteSpace: 'pre-wrap' });
      dialog.setAttribute('aria-describedby', description.id);
      dialog.append(description);
    }
    const actions = document.createElement('div');
    Object.assign(actions.style, { display: 'flex', flexWrap: 'wrap', justifyContent: 'flex-end', gap: `${theme.spacing.md}px`, marginTop: `${theme.spacing.lg}px` });
    let settled = false;
    const finish = (choice?: AlertButton, dismissed = false) => {
      if (settled) return;
      settled = true;
      dialog.close();
      dialog.remove();
      if (trigger instanceof HTMLElement && trigger.isConnected
        && !trigger.matches(':disabled, [aria-disabled="true"]') && trigger.getClientRects().length > 0) {
        trigger.focus({ preventScroll: true });
      }
      choice?.onPress?.();
      if (dismissed) options?.onDismiss?.();
    };
    for (const choice of choices) {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = choice.text ?? '확인';
      button.autofocus = choice.style === 'cancel' || choice.isPreferred === true;
      Object.assign(button.style, {
        border: `1px solid ${theme.colors.borderStrong}`, borderRadius: `${theme.radius.md}px`,
        minHeight: `${theme.control.touch}px`, padding: `${theme.spacing.md}px ${theme.spacing.lg}px`, font: 'inherit', fontSize: `${theme.fontSize.body}px`,
        cursor: 'pointer', background: theme.colors.surfaceAlt,
        color: choice.style === 'destructive' ? theme.colors.danger : theme.colors.text,
      });
      button.addEventListener('click', () => finish(choice));
      actions.append(button);
    }
    dialog.append(actions);
    dialog.addEventListener('cancel', (event) => {
      event.preventDefault();
      if (options?.cancelable !== false) finish(choices.find(({ style }) => style === 'cancel'), true);
    });
    document.body.append(dialog);
    dialog.showModal();
  },
};
