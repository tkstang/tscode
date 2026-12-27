/** A file or folder beside a document: `spaces.json` with `.history` gives `spaces.history`. */
export const beside = (file: string, ending: string) => file.replace(/(?:\.json)?$/u, ending);
