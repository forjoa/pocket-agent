/** Incremental NDJSON parser: feed it chunks of text, get whole JSON objects back. */
export function createNdjsonParser<T>(onValue: (value: T) => void) {
  let buffer = "";
  const emitLine = (line: string) => {
    const trimmed = line.trim();
    if (trimmed) onValue(JSON.parse(trimmed) as T);
  };
  return {
    push(chunk: string) {
      buffer += chunk;
      let nl: number;
      while ((nl = buffer.indexOf("\n")) !== -1) {
        emitLine(buffer.slice(0, nl));
        buffer = buffer.slice(nl + 1);
      }
    },
    flush() {
      emitLine(buffer);
      buffer = "";
    },
  };
}
