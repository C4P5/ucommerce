// Read HCS topic messages back, reassembling chunks.
//
// HCS splits any message over 1024 bytes, and the mirror node returns each
// chunk as its own message with `chunk_info`. A 1,911-byte signed assessment
// is therefore TWO messages, and a reader that JSON.parses the first one
// fails at byte 1024 — which is exactly how this was discovered.
//
// Keyless: the mirror node serves topic messages with no key and no account,
// so anyone grading the project can read the same stream we do.

/// Fetch messages from a topic, newest-complete-message first.
export async function readTopic({mirror, topicId, limit = 25}) {
    const res = await fetch(
        `${mirror}/api/v1/topics/${topicId}/messages?limit=${limit}&order=desc`
    );
    if (!res.ok) throw new Error(`${res.status} reading topic ${topicId}`);
    const {messages} = await res.json();

    // Group chunks by the transaction that started them. Unchunked messages
    // have no chunk_info and stand alone.
    const groups = new Map();
    for (const m of messages) {
        const key = m.chunk_info?.initial_transaction_id
            ? `${m.chunk_info.initial_transaction_id.account_id}-${m.chunk_info.initial_transaction_id.transaction_valid_start}`
            : m.consensus_timestamp;
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key).push(m);
    }

    const out = [];
    for (const [, chunks] of groups) {
        const total = chunks[0].chunk_info?.total ?? 1;
        if (chunks.length !== total) continue; // incomplete at this page boundary
        chunks.sort((a, b) => (a.chunk_info?.number ?? 1) - (b.chunk_info?.number ?? 1));

        const text = chunks
            .map((c) => Buffer.from(c.message, "base64").toString("utf8"))
            .join("");

        let body = null;
        try {
            body = JSON.parse(text);
        } catch {
            body = {raw: text};
        }

        out.push({
            sequenceNumbers: chunks.map((c) => Number(c.sequence_number)),
            consensusTimestamp: chunks[chunks.length - 1].consensus_timestamp,
            chunks: chunks.length,
            bytes: text.length,
            body
        });
    }

    return out.sort((a, b) => Number(b.consensusTimestamp) - Number(a.consensusTimestamp));
}
