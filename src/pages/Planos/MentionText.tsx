import BaseMentionText from "@/components/mentions/MentionText";
import type { PlanoComment } from "./planosTypes";

export default function MentionText({
  comment,
}: {
  comment: Pick<PlanoComment, "comentario" | "mentioned_users">;
}) {
  return (
    <BaseMentionText
      text={comment.comentario}
      mentionedUsers={comment.mentioned_users}
    />
  );
}
