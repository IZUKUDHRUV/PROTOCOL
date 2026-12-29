/** Reads a JSON answer, also when an MCP server sends it as an event stream (as it does to older clients). */
export function readAnswer(text) {
  const event = /^data: (\{.*\})$/m.exec(text);
  return JSON.parse(event && /^event: message$/m.test(text) ? event[1] : text);
}
