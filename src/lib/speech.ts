let finish: (() => void) | undefined;

export function isSpeechSupported() {
  try {
    return typeof window !== "undefined" && !!window.speechSynthesis &&
      typeof window.SpeechSynthesisUtterance === "function";
  } catch { return false; }
}

export function stopSpeech() {
  const done = finish;
  finish = undefined;
  try {
    if (isSpeechSupported()) window.speechSynthesis.cancel();
  } catch { /* Some embedded browsers expose a disabled engine. */ }
  done?.();
}

export function speakChinese(text: string, onEnd?: () => void) {
  stopSpeech();
  if (!isSpeechSupported() || !text.trim()) {
    onEnd?.();
    return;
  }
  const done = () => onEnd?.();
  finish = done;
  const settle = () => {
    if (finish !== done) return;
    finish = undefined;
    done();
  };
  try {
    const utterance = new window.SpeechSynthesisUtterance(text);
    utterance.lang = "zh-CN";
    utterance.rate = 0.88;
    utterance.onend = utterance.onerror = settle;
    window.speechSynthesis.speak(utterance);
  } catch { settle(); }
}
