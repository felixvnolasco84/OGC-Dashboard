import { v } from "convex/values";

export const storedMentionValidator = v.object({
  user_id: v.id("users"),
  name: v.string(),
  email: v.string(),
  start: v.optional(v.number()),
  end: v.optional(v.number()),
  label: v.optional(v.string()),
});
