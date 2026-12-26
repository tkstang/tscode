// Custom (tkstang/voice): the last few voice conversations, and feedback not sent yet, in this
// browser's storage only.
const stored = (key: string) => ({
  load: async (): Promise<unknown> => {
    const value = window.localStorage.getItem(key) ?? "null";
    try {
      return JSON.parse(value);
    } catch {
      // Unreadable is nothing kept; failing here would stop every later save.
      return null;
    }
  },
  save: async (value: unknown) => window.localStorage.setItem(key, JSON.stringify(value)),
});

export const voiceTalkStore = stored("t3code:custom:voice-mode:talks:v1");
export const voiceFeedbackStore = stored("t3code:custom:voice-mode:feedback:v1");
