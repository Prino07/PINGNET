const NOTE_TEMPLATES = [
    {
        id: 'signal-map',
        label: 'Signal Map',
        description: 'Turn scattered updates into one action board.',
        category: 'Rituals',
        color: '#fef3c7',
        title: 'Signal map for {today}',
        body: `North star
- 

Signals moving
- 

Heat check
- Warm:
- Cooling:

Next ping
- `
    },
    {
        id: 'decision-log',
        label: 'Decision Log',
        description: 'Lock down the call, context, and owner.',
        category: 'Decisions',
        color: '#dbeafe',
        title: 'Decision log',
        body: `Decision
- 

Why this path
- 

Risks to watch
- 

Owner
- 

Next checkpoint
- `
    },
    {
        id: 'handoff-note',
        label: 'Handoff Note',
        description: 'Package context for the next person touching the work.',
        category: 'Hand-offs',
        color: '#d1fae5',
        title: 'Handoff for {peerName}',
        body: `What is done
- 

What is still open
- 

Important links or files
- 

Best next step
- `
    },
];

const STOP_WORDS = new Set([
    'about', 'after', 'again', 'also', 'been', 'before', 'being', 'between', 'could',
    'does', 'from', 'have', 'into', 'just', 'like', 'make', 'more', 'need', 'next',
    'only', 'over', 'really', 'should', 'some', 'still', 'than', 'that', 'their',
    'them', 'then', 'there', 'these', 'they', 'this', 'those', 'want', 'were', 'what',
    'when', 'where', 'which', 'while', 'with', 'would', 'your', 'ours', 'mine', 'ourselves',
    'check', 'quick', 'thread', 'update', 'hello', 'thanks', 'please', 'ping',
]);

function formatLongDate(value) {
    if (!value) return 'Unknown time';
    try {
        return new Date(value).toLocaleString([], {
            month: 'short',
            day: 'numeric',
            hour: 'numeric',
            minute: '2-digit',
        });
    } catch {
        return 'Unknown time';
    }
}

function formatShortDate(value) {
    if (!value) return 'today';
    try {
        return new Date(value).toLocaleDateString([], {
            month: 'short',
            day: 'numeric',
        });
    } catch {
        return 'today';
    }
}

function trimSnippet(value, max = 80) {
    const text = String(value || '').replace(/\s+/g, ' ').trim();
    if (!text) return '';
    return text.length > max ? `${text.slice(0, max - 1)}...` : text;
}

function describeMessage(message) {
    if (!message) return 'No message content';

    if (message.message_type === 'image' || message.message_type === 'video' || message.message_type === 'file') {
        try {
            const info = JSON.parse(message.content || '{}');
            const label = info.fileName || 'attachment';
            if (message.message_type === 'image') return `[Image] ${label}`;
            if (message.message_type === 'video') return `[Video] ${label}`;
            return `[File] ${label}`;
        } catch {
            return `[${String(message.message_type || 'file').toUpperCase()}] attachment`;
        }
    }

    return String(message.content || '').trim() || 'Empty message';
}

function fillTemplate(text, replacements) {
    return String(text || '').replace(/\{(\w+)\}/g, (_, key) => replacements[key] ?? '');
}

function collectKeywords(messages) {
    const frequency = new Map();

    for (const msg of messages || []) {
        if (msg?.message_type && msg.message_type !== 'text') continue;
        const words = String(msg?.content || '')
            .toLowerCase()
            .match(/[a-z][a-z0-9_-]{2,}/g);

        for (const word of words || []) {
            if (STOP_WORDS.has(word)) continue;
            frequency.set(word, (frequency.get(word) || 0) + 1);
        }
    }

    return Array.from(frequency.entries())
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
        .slice(0, 3)
        .map(([word]) => word);
}

function resolveRhythmLabel(totalMessages, recentMessages24h, mediaCount) {
    if (totalMessages === 0) return 'Fresh slate';
    if (recentMessages24h >= 8) return 'Fast-moving loop';
    if (recentMessages24h >= 3) return 'Active thread';
    if (mediaCount >= 3) return 'Media-heavy lane';
    if (totalMessages >= 10) return 'Steady archive';
    return 'Light-touch thread';
}

function resolveBalanceLabel(mineCount, theirCount) {
    if (!mineCount && !theirCount) return 'No activity yet';
    if (!theirCount) return 'Mostly your updates';
    if (!mineCount) return 'Mostly their updates';

    const ratio = mineCount / Math.max(theirCount, 1);
    if (ratio > 1.4) return 'You are driving the thread';
    if (ratio < 0.7) return 'They are driving the thread';
    return 'Balanced back-and-forth';
}

function resolveAttentionState({ totalMessages, pendingCount, openQuestions, lastActive, recentMessages24h }) {
    if (totalMessages === 0) {
        return {
            label: 'Ready to start',
            tone: 'calm',
            nextStep: 'Break the ice with a short opener.',
        };
    }

    if (openQuestions.length > 0) {
        return {
            label: 'Reply pending',
            tone: 'warning',
            nextStep: 'Close the loop on the latest open question.',
        };
    }

    if (pendingCount > 0) {
        return {
            label: 'Awaiting delivery',
            tone: 'info',
            nextStep: 'Keep the thread open until delivery lands.',
        };
    }

    if (recentMessages24h >= 8) {
        return {
            label: 'High momentum',
            tone: 'accent',
            nextStep: 'Capture the decision before the thread drifts.',
        };
    }

    const lastActiveMs = new Date(lastActive || 0).getTime();
    if (Number.isFinite(lastActiveMs) && (Date.now() - lastActiveMs) > (3 * 24 * 60 * 60 * 1000)) {
        return {
            label: 'Cooling down',
            tone: 'muted',
            nextStep: 'Send a concise checkpoint to reactivate the thread.',
        };
    }

    return {
        label: 'In good shape',
        tone: 'calm',
        nextStep: 'Use a quick prompt to keep the thread moving.',
    };
}

function extractQuestionSnippets(content) {
    const normalized = String(content || '').replace(/\s+/g, ' ').trim();
    if (!normalized.includes('?')) return [];

    const snippets = normalized
        .match(/[^?]{3,}\?/g)
        ?.map(part => trimSnippet(part.trim(), 120))
        .filter(Boolean) || [];

    if (snippets.length > 0) return snippets;
    return [trimSnippet(normalized, 120)];
}

function collectOpenQuestions(messages, deviceId, peerName) {
    const safeMessages = Array.isArray(messages) ? messages : [];
    const openQuestions = [];

    for (let index = safeMessages.length - 1; index >= 0; index -= 1) {
        const msg = safeMessages[index];
        if (!msg || msg.sender_id === deviceId) continue;
        if (msg.message_type && msg.message_type !== 'text') continue;

        const snippets = extractQuestionSnippets(msg.content);
        if (snippets.length === 0) continue;

        const hasReplyAfter = safeMessages.slice(index + 1).some(next => next?.sender_id === deviceId);
        if (hasReplyAfter) continue;

        for (const snippet of snippets) {
            openQuestions.push({
                id: `${msg.id || index}-${snippet}`,
                text: snippet,
                askedAt: msg.created_at || null,
                asker: msg.sender_name || peerName || 'Contact',
                replyPrompt: `Replying to "${snippet}"\n\nMy answer:\n- `,
            });
        }

        if (openQuestions.length >= 3) break;
    }

    return openQuestions.slice(0, 3);
}

export function createTemplatedNote(template, context = {}) {
    const selectedTemplate = typeof template === 'string'
        ? NOTE_TEMPLATES.find(entry => entry.id === template)
        : template;

    const replacements = {
        today: formatShortDate(Date.now()),
        peerName: context.peerName || 'teammate',
        localUserName: context.localUserName || 'You',
    };

    if (!selectedTemplate) {
        return {
            id: '',
            title: '',
            content: '',
            color: '#fef3c7',
            pinned: false,
            category: '',
        };
    }

    return {
        id: '',
        title: fillTemplate(selectedTemplate.title, replacements),
        content: fillTemplate(selectedTemplate.body, replacements),
        color: selectedTemplate.color,
        pinned: false,
        category: selectedTemplate.category,
    };
}

export function buildMessageCaptureNote(message, context = {}) {
    const peerName = context.peerName || 'Conversation';
    const author = message?.sender_id === context.deviceId
        ? 'You'
        : (message?.sender_name || peerName || 'Contact');
    const descriptor = trimSnippet(describeMessage(message), 58) || 'Captured message';

    return {
        title: `${peerName}: ${descriptor}`,
        content: `Captured ${formatLongDate(message?.created_at || Date.now())}

From ${author}
${describeMessage(message)}

Why it matters
- 

Next move
- `,
        color: '#ede9fe',
        pinned: false,
        category: 'Chat Captures',
    };
}

export function buildConversationPulse(messages, context = {}) {
    const safeMessages = Array.isArray(messages) ? messages : [];
    const deviceId = context.deviceId;
    const peerName = context.peerName || 'this thread';

    const mineCount = safeMessages.filter(msg => msg?.sender_id === deviceId).length;
    const theirCount = Math.max(safeMessages.length - mineCount, 0);
    const mediaCount = safeMessages.filter(msg => ['image', 'video', 'file'].includes(msg?.message_type)).length;
    const pendingCount = safeMessages.filter(msg => msg?.sender_id === deviceId && !msg?.is_delivered).length;
    const firstTouch = safeMessages[0]?.created_at || null;
    const lastActive = safeMessages[safeMessages.length - 1]?.created_at || null;
    const keywords = collectKeywords(safeMessages);

    const now = Date.now();
    const recentMessages24h = safeMessages.filter(msg => {
        const ts = new Date(msg?.created_at || 0).getTime();
        return Number.isFinite(ts) && (now - ts) <= 24 * 60 * 60 * 1000;
    }).length;

    const focusTopic = keywords[0] || 'the latest thread';
    const rhythmLabel = resolveRhythmLabel(safeMessages.length, recentMessages24h, mediaCount);
    const balanceLabel = resolveBalanceLabel(mineCount, theirCount);
    const openQuestions = collectOpenQuestions(safeMessages, deviceId, peerName);
    const attention = resolveAttentionState({
        totalMessages: safeMessages.length,
        pendingCount,
        openQuestions,
        lastActive,
        recentMessages24h,
    });

    return {
        totalMessages: safeMessages.length,
        mineCount,
        theirCount,
        mediaCount,
        pendingCount,
        firstTouch,
        lastActive,
        recentMessages24h,
        keywords,
        rhythmLabel,
        balanceLabel,
        openQuestions,
        attentionLabel: attention.label,
        attentionTone: attention.tone,
        nextStep: attention.nextStep,
        summary: safeMessages.length === 0 ? `Fresh slate with ${peerName}` : `${rhythmLabel} with ${peerName}`,
        quickPrompts: [
            ...(openQuestions[0] ? [{
                id: 'answer-open-question',
                label: 'Answer Question',
                text: openQuestions[0].replyPrompt,
            }] : []),
            {
                id: 'follow-up',
                label: 'Follow Up',
                text: `Quick follow-up on ${focusTopic}: what changed since our last update?`,
            },
            {
                id: 'mini-sync',
                label: 'Mini Sync',
                text: `Mini sync for ${peerName}:
1. What moved forward?
2. What is blocked?
3. What is the next checkpoint?`,
            },
            {
                id: 'decision-check',
                label: 'Decision Check',
                text: `Decision check on ${focusTopic}:
- What is locked in?
- What is still open?
- Who owns the next move?`,
            },
        ],
    };
}

export function buildConversationSnapshotNote(messages, context = {}) {
    const pulse = buildConversationPulse(messages, context);
    const peerName = context.peerName || 'Conversation';
    const safeMessages = Array.isArray(messages) ? messages : [];

    const recentThread = safeMessages.length === 0
        ? '- No messages yet'
        : safeMessages.slice(-6).map(msg => {
            const speaker = msg?.sender_id === context.deviceId ? 'You' : (msg?.sender_name || peerName);
            return `- ${speaker}: ${trimSnippet(describeMessage(msg), 120)}`;
        }).join('\n');

    return {
        title: `${peerName} pulse snapshot`,
        content: `Captured ${formatLongDate(Date.now())}

Pulse
- ${pulse.summary}
- Balance: ${pulse.balanceLabel}
- Messages: ${pulse.totalMessages}
- Shared media: ${pulse.mediaCount}
- Pending sends: ${pulse.pendingCount}
- First touch: ${pulse.firstTouch ? formatLongDate(pulse.firstTouch) : 'Just starting'}
- Last active: ${pulse.lastActive ? formatLongDate(pulse.lastActive) : 'No activity yet'}
- Signal words: ${pulse.keywords.length ? pulse.keywords.join(', ') : 'No clear pattern yet'}
- Open questions: ${pulse.openQuestions.length || 0}
- Attention: ${pulse.attentionLabel}

Open questions
${pulse.openQuestions.length
            ? pulse.openQuestions.map(question => `- ${question.text}`).join('\n')
            : '- No unanswered questions detected'}

Recent thread
${recentThread}

Action lane
- [ ] Reply with the next decision
- [ ] Capture a concrete owner
- [ ] Set the next checkpoint

Suggested next step
- ${pulse.nextStep}`,
        color: '#dbeafe',
        pinned: false,
        category: 'Chat Snapshots',
    };
}

export function noteToMarkdown(note) {
    const title = note?.title || 'Untitled note';
    const category = note?.category || 'Uncategorized';
    const updatedAt = note?.updated_at || note?.created_at || Date.now();
    const content = String(note?.content || '').trim();

    return `# ${title}

- Category: ${category}
- Updated: ${formatLongDate(updatedAt)}

${content}
`;
}

function sanitizeFileStem(value) {
    return String(value || 'note')
        .trim()
        .replace(/[<>:"/\\|?*\x00-\x1F]/g, '-')
        .replace(/\s+/g, ' ')
        .slice(0, 64) || 'note';
}

export function downloadTextFile(filename, content, mimeType = 'text/plain;charset=utf-8') {
    if (typeof window === 'undefined') return;

    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    document.body.removeChild(anchor);
    URL.revokeObjectURL(url);
}

export function exportNoteToMarkdown(note) {
    const fileName = `${sanitizeFileStem(note?.title)}.md`;
    downloadTextFile(fileName, noteToMarkdown(note), 'text/markdown;charset=utf-8');
}

export { NOTE_TEMPLATES };
