export function shouldIgnoreImeSubmit(event?: { nativeEvent?: unknown }): boolean {
  const nativeEvent = event?.nativeEvent;
  if (typeof nativeEvent !== 'object' || nativeEvent === null) return false;
  return ('isComposing' in nativeEvent && nativeEvent.isComposing === true)
    || ('keyCode' in nativeEvent && nativeEvent.keyCode === 229);
}
