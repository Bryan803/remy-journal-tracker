export function isRecognizedTimeZone(timeZone: string) {
  if (!timeZone || timeZone.trim() !== timeZone || /^[+-]\d{2}:\d{2}$/.test(timeZone)) return false;
  try {
    new Intl.DateTimeFormat('en', { timeZone }).format();
    return true;
  } catch {
    return false;
  }
}
