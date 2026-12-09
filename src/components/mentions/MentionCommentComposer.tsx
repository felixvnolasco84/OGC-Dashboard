import { Button } from "@/components/ui/button";
import { Loader2, Send } from "lucide-react";
import MentionTextarea, { MAX_MENTIONS } from "./MentionTextarea";
import type { CommentMentionDraft, MentionableUser } from "./mentionTypes";

export default function MentionCommentComposer({
  value,
  mentions,
  mentionableUsers,
  submitting,
  onChange,
  onSubmit,
  placeholder = "Escribe un comentario. Usa @ para etiquetar",
  rows = 3,
  maxLength = 3000,
  hideSubmit = false,
  id,
  autoFocus,
  square = false,
}: {
  value: string;
  mentions: CommentMentionDraft[];
  mentionableUsers: MentionableUser[];
  submitting: boolean;
  onChange: (value: string, mentions: CommentMentionDraft[]) => void;
  onSubmit: () => void;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  hideSubmit?: boolean;
  id?: string;
  autoFocus?: boolean;
  square?: boolean;
}) {
  return (
    <div className="space-y-2">
      <MentionTextarea
        id={id}
        autoFocus={autoFocus}
        value={value}
        mentions={mentions}
        mentionableUsers={mentionableUsers}
        disabled={submitting}
        onChange={onChange}
        onSubmitShortcut={onSubmit}
        placeholder={placeholder}
        rows={rows}
        maxLength={maxLength}
        square={square}
      />

      <div className="flex items-center justify-between gap-3">
        <span className="text-xs text-muted-foreground">
          {mentions.length >= MAX_MENTIONS
            ? `Máximo de ${MAX_MENTIONS} menciones alcanzado`
            : "Escribe @ para etiquetar · Ctrl/⌘ + Enter para enviar"}
        </span>
        {!hideSubmit && (
          <Button
            type="button"
            onClick={onSubmit}
            disabled={submitting || !value.trim()}
            className="h-9 gap-2 rounded-sm"
          >
            {submitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4" />
            )}
            Enviar
          </Button>
        )}
      </div>
    </div>
  );
}
