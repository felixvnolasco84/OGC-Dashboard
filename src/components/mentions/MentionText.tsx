import { cn } from "@/lib/utils";
import type { StoredMention } from "./mentionTypes";

function escapeRegExp(value: string) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export default function MentionText({
  text,
  mentionedUsers,
  dark = false,
}: {
  text: string;
  mentionedUsers?: StoredMention[];
  dark?: boolean;
}) {
  const users = mentionedUsers || [];
  if (users.length === 0) return <>{text}</>;

  const pillClass = cn(
    "inline rounded-sm border px-1 py-0.5 font-medium",
    dark
      ? "border-on-color/30 bg-on-color/15 text-on-color"
      : "border-border bg-card text-foreground",
  );

  const rangedUsers = users
    .flatMap((user) => {
      if (
        typeof user.start !== "number" ||
        typeof user.end !== "number" ||
        !Number.isInteger(user.start) ||
        !Number.isInteger(user.end) ||
        !user.label ||
        user.start < 0 ||
        user.end <= user.start ||
        text.slice(user.start, user.end) !== user.label
      ) {
        return [];
      }
      return [{ user, start: user.start, end: user.end, label: user.label }];
    })
    .sort((a, b) => a.start - b.start);

  const hasValidRanges =
    rangedUsers.length === users.length &&
    rangedUsers.every(
      (mention, index) =>
        index === 0 || mention.start >= rangedUsers[index - 1].end,
    );

  if (hasValidRanges) {
    let cursor = 0;
    return (
      <>
        {rangedUsers.flatMap((mention, index) => {
          const before = text.slice(cursor, mention.start);
          cursor = mention.end;
          return [
            before ? <span key={`text-${index}`}>{before}</span> : null,
            <span
              key={`mention-${index}-${mention.user.user_id}`}
              className={pillClass}
              title={mention.user.email}
            >
              {mention.label}
            </span>,
            index === rangedUsers.length - 1 ? (
              <span key="text-tail">{text.slice(cursor)}</span>
            ) : null,
          ];
        })}
      </>
    );
  }

  const tokenEntries = users.flatMap((user) => [
    ...(user.name.trim() ? [{ token: `@${user.name}`, user }] : []),
    ...(user.email.trim() ? [{ token: `@${user.email}`, user }] : []),
  ]);
  if (tokenEntries.length === 0) return <>{text}</>;

  const tokensByValue = new Map(
    tokenEntries.map((entry) => [entry.token.toLocaleLowerCase("es"), entry]),
  );
  const expression = new RegExp(
    `(${tokenEntries
      .map((entry) => escapeRegExp(entry.token))
      .sort((a, b) => b.length - a.length)
      .join("|")})`,
    "gi",
  );

  return (
    <>
      {text.split(expression).map((part, index) => {
        const mention = tokensByValue.get(part.toLocaleLowerCase("es"));
        if (!mention) return <span key={`${index}-${part}`}>{part}</span>;
        return (
          <span
            key={`${index}-${mention.user.user_id}`}
            className={pillClass}
            title={mention.user.email}
          >
            {part}
          </span>
        );
      })}
    </>
  );
}
