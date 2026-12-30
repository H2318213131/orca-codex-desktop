import type { Message, Page, Reply } from "./protocol";

// As in Orca's liveCodexMessages, stream text belongs to one turn, never to saved history.
export function liveMessages(page: Page, replies: Reply[]) {
  const rows = page.messages.slice();
  for (const reply of replies) {
    if (!reply.text || reply.turnId !== page.latestTurnId) continue;
    const index = rows.findIndex((m) => m.turnId === reply.turnId && m.id === reply.itemId);
    const current = rows[index];
    if (!current) {
      rows.push({ user: false, text: reply.text, turnId: reply.turnId, id: reply.itemId });
    } else if (
      !current.user &&
      reply.text.length > current.text.length &&
      reply.text.startsWith(current.text)
    ) {
      rows[index] = { ...current, text: reply.text };
    }
  }
  return rows;
}

// Orca limits one Text to 16 KiB, Markdown to 64 KiB, and the whole panel to 512 KiB.
// Split for display only. The next Desktop cursor always follows the entire original page.
export function textWindows(messages: Message[]) {
  const parts: Message[][] = [[]];
  let size = 0;
  for (const message of messages) {
    const limit = message.user ? 4000 : 15000;
    for (let first = 0; first < message.text.length;) {
      let end = Math.min(first + limit, message.text.length);
      if (end < message.text.length && /[\uD800-\uDBFF]/.test(message.text[end - 1]!)) end--;
      const text = message.text.slice(first, end);
      if (size + text.length > 40000) {
        parts.push([]);
        size = 0;
      }
      parts[parts.length - 1]!.push({ ...message, text });
      size += text.length;
      first = end;
    }
  }
  return parts;
}
