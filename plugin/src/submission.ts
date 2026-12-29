// Orca shared/identifiers/non-secure-context-uuid.ts. A component guest may lack randomUUID.
export function createNonSecureContextUuid(): string {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === "function") {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  if (typeof cryptoApi?.getRandomValues === "function") {
    cryptoApi.getRandomValues(bytes);
  } else {
    // Correlation only. Authorization is checked separately on the verified peer.
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = Math.floor(Math.random() * 256);
    }
  }
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0"));
  return `${hex.slice(0, 4).join("")}-${hex.slice(4, 6).join("")}-${hex
    .slice(6, 8)
    .join("")}-${hex.slice(8, 10).join("")}-${hex.slice(10, 16).join("")}`;
}

// Orca shared/ai-vault/local-codex-submission.ts, limited to explicit sends in this panel.
type LocalCodexSendResult = "started" | "unavailable" | "unknown";
type LocalCodexDelivery = "received" | "completed" | "failed" | "interrupted";
type Attempt = {
  request: string;
  state: LocalCodexSendResult | "sending" | "received";
  delivered?: (late: boolean) => void;
  release?: () => void;
};

export function codexSubmissionAccepted(state?: Attempt["state"]) {
  return state === "started" || state === "received";
}

export function createCodexSubmission() {
  let attempt: Attempt | undefined;
  return {
    snapshot: () => attempt,
    clear(request?: string) {
      if (attempt && attempt.state !== "sending" && attempt.request === request) {
        attempt = undefined;
      }
    },
    receive(request: string, receipt: LocalCodexDelivery | undefined) {
      if (
        (receipt !== "received" && receipt !== "completed") ||
        attempt?.request !== request ||
        !attempt.delivered
      ) {
        return;
      }
      const { delivered, release } = attempt;
      attempt = { request, state: "received" };
      release?.();
      delivered(!release);
    },
    async send(
      request: string,
      invoke: () => Promise<LocalCodexSendResult>,
      delivered?: Attempt["delivered"],
    ) {
      if (attempt?.state === "sending" || attempt?.state === "unknown") {
        return;
      }
      // Only this request's verified message may finish the send ahead of its RPC.
      let release!: () => void;
      const receipt = new Promise<"received">((resolve) => {
        release = () => resolve("received");
      });
      const pending: Attempt = { request, state: "sending", delivered, release };
      attempt = pending;
      let state: LocalCodexSendResult | "received";
      try {
        state = await Promise.race([invoke(), receipt]);
      } catch {
        state = "unknown";
      }
      // A receipt may publish even between RPC resolution and this continuation.
      if (attempt !== pending) {
        return "received" as const;
      }
      attempt = { request, state, delivered: state === "unknown" ? delivered : undefined };
      if (codexSubmissionAccepted(state)) {
        delivered?.(false);
      }
      return state;
    },
  };
}
