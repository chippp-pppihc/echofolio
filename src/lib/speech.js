export function getEnglishVoices(locale) {
  const voices = window.speechSynthesis?.getVoices?.() || [];
  const english = voices.filter((voice) =>
    voice.lang.toLowerCase().startsWith("en")
  );
  const preferred = english.filter((voice) =>
    voice.lang.toLowerCase().startsWith(String(locale || "en-US").toLowerCase())
  );
  return preferred.length ? preferred : english;
}

export function speakText(
  text,
  {
    locale = "en-US",
    rate = 0.9,
    voiceIndex = 0,
    onBoundary,
    onEnd,
    onStart,
    onError
  } = {}
) {
  if (!("speechSynthesis" in window)) {
    throw new Error("Speech is not supported");
  }
  window.speechSynthesis.cancel();
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = locale;
  utterance.rate = Number(rate);
  const voices = getEnglishVoices(locale);
  if (voices.length) utterance.voice = voices[voiceIndex % voices.length];
  utterance.onend = () => onEnd?.();
  utterance.onerror = (event) => {
    if (event.error !== "canceled" && event.error !== "interrupted") {
      onError?.(event);
      onEnd?.();
    }
  };
  utterance.onstart = () => onStart?.();
  utterance.onboundary = (event) => onBoundary?.(event);
  window.speechSynthesis.speak(utterance);
  return utterance;
}

export function cancelSpeech() {
  window.speechSynthesis?.cancel?.();
}
