import {
  useMemo,
  useRef,
  useState,
  type ComponentProps,
  type KeyboardEvent,
  type RefObject,
} from "react";
import type { Id } from "../../../convex/_generated/dataModel";
import { Textarea } from "@/components/ui/textarea";
import { X } from "lucide-react";
import { cn } from "@/lib/utils";
import { getActiveMention, rebaseMentionRanges } from "@/lib/mentionRanges";
import type { CommentMentionDraft, MentionableUser } from "./mentionTypes";

export const MAX_MENTIONS = 20;

function mentionToken(user: MentionableUser) {
  return `@${user.name.trim() || user.email.trim()}`;
}

function displayUserName(user: MentionableUser) {
  const name = user.name.trim();
  if (name) return name;
  return user.email.split("@")[0]?.trim() || "Usuario sin perfil";
}

function userInitials(user: MentionableUser) {
  return displayUserName(user)
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toLocaleUpperCase("es");
}

function roleLabel(role: string) {
  const labels: Record<string, string> = {
    admin: "Administrador",
    user: "Usuario",
    viewer: "Lector",
    contratista: "Contratista",
    finance: "Finanzas",
    almacenista: "Almacenista",
  };
  return labels[role] || role;
}

export type MentionTextareaProps = {
  value: string;
  mentions: CommentMentionDraft[];
  mentionableUsers?: MentionableUser[];
  onChange: (value: string, mentions: CommentMentionDraft[]) => void;
  onSubmitShortcut?: () => void;
  id?: string;
  ariaDescribedBy?: string;
  placeholder?: string;
  rows?: number;
  maxLength?: number;
  disabled?: boolean;
  autoFocus?: boolean;
  className?: string;
  textareaRef?: RefObject<HTMLTextAreaElement>;
  dark?: boolean;
  square?: boolean;
  variant?: ComponentProps<typeof Textarea>["variant"];
  dropdownPlacement?: "bottom" | "top";
  showHint?: boolean;
  hintText?: string;
};

export default function MentionTextarea({
  value,
  mentions,
  mentionableUsers = [],
  onChange,
  onSubmitShortcut,
  id,
  ariaDescribedBy,
  placeholder,
  rows = 3,
  maxLength,
  disabled = false,
  autoFocus,
  className,
  textareaRef: externalRef,
  dark = false,
  square = false,
  variant,
  dropdownPlacement = "bottom",
  showHint = false,
  hintText,
}: MentionTextareaProps) {
  const internalRef = useRef<HTMLTextAreaElement>(null);
  const textareaRef = externalRef ?? internalRef;
  const [caret, setCaret] = useState(0);
  const [focused, setFocused] = useState(false);
  const [dismissedAtStart, setDismissedAtStart] = useState<number | null>(null);
  const [selectedSuggestion, setSelectedSuggestion] = useState(0);

  const activeMention = focused ? getActiveMention(value, caret) : undefined;
  const isDismissed =
    activeMention !== undefined && dismissedAtStart === activeMention.start;

  const mentionedIds = useMemo(
    () => new Set(mentions.map((mention) => mention.user_id)),
    [mentions],
  );
  const mentionableUsersById = useMemo(
    () => new Map(mentionableUsers.map((user) => [user._id, user])),
    [mentionableUsers],
  );
  const suggestions = useMemo(() => {
    if (!activeMention || isDismissed || mentions.length >= MAX_MENTIONS) {
      return [];
    }
    const query = activeMention.query.toLocaleLowerCase("es");
    return mentionableUsers
      .filter((user) => {
        if (mentionedIds.has(user._id)) return false;
        return (
          !query ||
          user.name.toLocaleLowerCase("es").includes(query) ||
          user.email.toLocaleLowerCase("es").includes(query)
        );
      })
      .slice(0, 6);
  }, [activeMention, isDismissed, mentionableUsers, mentionedIds, mentions.length]);

  const setCaretFromTextarea = () => {
    setCaret(textareaRef.current?.selectionStart ?? value.length);
    setDismissedAtStart(null);
    setSelectedSuggestion(0);
  };

  const handleValueChange = (nextValue: string, nextCaret: number) => {
    onChange(nextValue, rebaseMentionRanges(value, nextValue, mentions));
    setCaret(nextCaret);
    setDismissedAtStart(null);
    setSelectedSuggestion(0);
  };

  const selectSuggestion = (user: MentionableUser) => {
    if (!activeMention || mentions.length >= MAX_MENTIONS) return;
    const label = mentionToken(user);
    const token = `${label} `;
    const nextValue =
      value.slice(0, activeMention.start) + token + value.slice(activeMention.end);
    const nextCaret = activeMention.start + token.length;
    const retainedMentions = rebaseMentionRanges(value, nextValue, mentions);
    onChange(
      nextValue,
      [
        ...retainedMentions,
        {
          user_id: user._id,
          start: activeMention.start,
          end: activeMention.start + label.length,
          label,
        },
      ].sort((a, b) => a.start - b.start),
    );
    setCaret(nextCaret);
    setDismissedAtStart(null);
    setSelectedSuggestion(0);
    requestAnimationFrame(() => {
      textareaRef.current?.focus();
      textareaRef.current?.setSelectionRange(nextCaret, nextCaret);
    });
  };

  const removeMention = (userId: Id<"users">) => {
    const mention = mentions.find((item) => item.user_id === userId);
    if (!mention) return;
    const replacement = mention.label.startsWith("@")
      ? mention.label.slice(1)
      : mention.label;
    const nextValue =
      value.slice(0, mention.start) + replacement + value.slice(mention.end);
    onChange(
      nextValue,
      rebaseMentionRanges(
        value,
        nextValue,
        mentions.filter((item) => item.user_id !== userId),
      ),
    );
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (disabled) return;
    if (suggestions.length > 0) {
      if (event.key === "ArrowDown") {
        event.preventDefault();
        setSelectedSuggestion((index) => (index + 1) % suggestions.length);
        return;
      }
      if (event.key === "ArrowUp") {
        event.preventDefault();
        setSelectedSuggestion(
          (index) => (index - 1 + suggestions.length) % suggestions.length,
        );
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        selectSuggestion(suggestions[selectedSuggestion] || suggestions[0]);
        return;
      }
      if (event.key === "Escape" && activeMention) {
        event.preventDefault();
        event.stopPropagation();
        setDismissedAtStart(activeMention.start);
        return;
      }
    }
    if ((event.ctrlKey || event.metaKey) && event.key === "Enter" && onSubmitShortcut) {
      event.preventDefault();
      onSubmitShortcut();
    }
  };

  const radiusClass = square ? "rounded-none" : "rounded-sm";
  const showDropdown = Boolean(activeMention && suggestions.length > 0);

  return (
    <div className="space-y-2">
      <div className="relative">
        <Textarea
          id={id}
          aria-describedby={ariaDescribedBy}
          autoFocus={autoFocus}
          ref={textareaRef}
          value={value}
          disabled={disabled}
          variant={variant}
          onFocus={() => {
            setFocused(true);
            setCaretFromTextarea();
          }}
          onBlur={() => setFocused(false)}
          onChange={(event) =>
            handleValueChange(event.target.value, event.target.selectionStart)
          }
          onClick={setCaretFromTextarea}
          onKeyUp={(event) => {
            if (!["ArrowDown", "ArrowUp", "Enter", "Tab", "Escape"].includes(event.key)) {
              setCaretFromTextarea();
            }
          }}
          onKeyDown={handleKeyDown}
          placeholder={placeholder}
          rows={rows}
          maxLength={maxLength}
          className={cn(radiusClass, "shadow-none", className)}
        />

        {showDropdown && (
          <div
            role="listbox"
            aria-label="Integrantes disponibles"
            className={cn(
              "absolute left-0 right-0 z-[80] max-h-64 overflow-y-auto border border-border bg-card p-1 text-foreground shadow-xl",
              radiusClass,
              dropdownPlacement === "top" ? "bottom-full mb-1" : "top-full mt-1",
            )}
          >
            {suggestions.map((user, index) => (
              <button
                key={user._id}
                type="button"
                disabled={disabled}
                role="option"
                aria-selected={selectedSuggestion === index}
                onMouseDown={(event) => {
                  event.preventDefault();
                  selectSuggestion(user);
                }}
                className={cn(
                  "flex w-full items-center gap-3 px-3 py-2 text-left transition-colors",
                  radiusClass,
                  selectedSuggestion === index ? "bg-muted" : "bg-card hover:bg-muted/60",
                )}
              >
                <span
                  className={cn(
                    "flex h-8 w-8 shrink-0 items-center justify-center border border-border bg-muted text-xs font-medium text-subtle-foreground",
                    radiusClass,
                  )}
                >
                  {userInitials(user)}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-foreground">
                    {displayUserName(user)}
                  </span>
                  <span className="block truncate text-xs text-muted-foreground">
                    {user.email}
                  </span>
                </span>
                <span className="text-xs text-muted-foreground">
                  {roleLabel(user.role)}
                </span>
              </button>
            ))}
          </div>
        )}
      </div>

      {mentions.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {mentions.map((mention) => {
            const user = mentionableUsersById.get(mention.user_id);
            return (
              <span
                key={mention.user_id}
                className={cn(
                  "inline-flex items-center gap-1.5 border px-2 py-1 text-xs",
                  radiusClass,
                  dark
                    ? "border-on-color/25 bg-on-color/10 text-on-color"
                    : "border-border bg-card text-subtle-foreground",
                )}
                title={user?.email}
              >
                {mention.label}
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => removeMention(mention.user_id)}
                  className={radiusClass}
                  aria-label={`Quitar mención de ${user?.name || mention.label}`}
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {showHint && mentionableUsers.length > 0 && (
        <p
          className={cn(
            "text-xs",
            dark ? "text-on-color/70" : "text-muted-foreground",
          )}
        >
          {mentions.length >= MAX_MENTIONS
            ? `Máximo de ${MAX_MENTIONS} menciones alcanzado`
            : hintText || "Escribe @ para etiquetar"}
        </p>
      )}
    </div>
  );
}
