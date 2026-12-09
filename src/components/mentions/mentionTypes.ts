import type { Id } from "../../../convex/_generated/dataModel";

export type MentionModule =
  | "planos"
  | "tareas"
  | "rfis"
  | "bitacora_foto"
  | "programa_obra"
  | "requisiciones";

export type MentionableUser = {
  _id: Id<"users">;
  clerkId: string;
  name: string;
  email: string;
  role: string;
  identity_incomplete: boolean;
};

export type CommentMentionDraft = {
  user_id: Id<"users">;
  start: number;
  end: number;
  label: string;
};

export type StoredMention = {
  user_id: Id<"users">;
  name: string;
  email: string;
  start?: number;
  end?: number;
  label?: string;
};

export type UnifiedMentionNotification = {
  _id: string;
  source_table: "mention_notifications" | "plano_mention_notifications";
  module: MentionModule;
  module_label: string;
  proyecto?: Id<"desarrollos">;
  proyecto_nombre?: string;
  target_title: string;
  context_label?: string;
  target_url: string;
  actor_id: Id<"users">;
  actor_name: string;
  comment_excerpt: string;
  created_at: number;
  read_at?: number;
  is_unread: boolean;
};

export function storedMentionsToDrafts(
  text: string,
  mentionedUsers?: StoredMention[],
): CommentMentionDraft[] {
  if (!mentionedUsers?.length) return [];
  const drafts: CommentMentionDraft[] = [];
  const usedUsers = new Set<string>();

  for (const mention of mentionedUsers) {
    if (usedUsers.has(mention.user_id)) continue;
    if (
      typeof mention.start === "number" &&
      typeof mention.end === "number" &&
      Number.isInteger(mention.start) &&
      Number.isInteger(mention.end) &&
      mention.label &&
      mention.start >= 0 &&
      mention.end > mention.start &&
      mention.end <= text.length &&
      text.slice(mention.start, mention.end) === mention.label
    ) {
      drafts.push({
        user_id: mention.user_id,
        start: mention.start,
        end: mention.end,
        label: mention.label,
      });
      usedUsers.add(mention.user_id);
      continue;
    }

    const candidates = [
      mention.label,
      mention.name.trim() ? `@${mention.name.trim()}` : undefined,
      mention.email.trim() ? `@${mention.email.trim()}` : undefined,
    ].filter((item): item is string => Boolean(item));

    for (const candidate of candidates) {
      const index = text.indexOf(candidate);
      if (index !== -1) {
        drafts.push({
          user_id: mention.user_id,
          start: index,
          end: index + candidate.length,
          label: candidate,
        });
        usedUsers.add(mention.user_id);
        break;
      }
    }
  }

  return drafts.sort((a, b) => a.start - b.start);
}

export function trimMentionDraft(
  rawText: string,
  mentions: CommentMentionDraft[],
): { text: string; mentions: CommentMentionDraft[] } {
  const leadingWhitespace = rawText.length - rawText.trimStart().length;
  const text = rawText.trim();
  if (!text || mentions.length === 0) {
    return { text, mentions: [] };
  }
  const adjusted = mentions
    .map((mention) => ({
      ...mention,
      start: mention.start - leadingWhitespace,
      end: mention.end - leadingWhitespace,
    }))
    .filter(
      (mention) =>
        mention.start >= 0 &&
        mention.end > mention.start &&
        mention.end <= text.length &&
        text.slice(mention.start, mention.end) === mention.label,
    );
  return { text, mentions: adjusted };
}
