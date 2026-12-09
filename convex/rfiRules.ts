export type RfiPermissionUser = {
  _id: string;
  role: string;
};

export type RfiPermissionTarget = {
  creator_id: string;
  rfi_manager_id?: string;
  status: string;
};

export type RfiVisibilityTarget = RfiPermissionTarget & {
  assignee_ids: readonly string[];
  distribution_user_ids: readonly string[];
  is_private: boolean;
};

export function isInRfiAudience(
  user: Pick<RfiPermissionUser, "_id">,
  rfi: Pick<
    RfiVisibilityTarget,
    "creator_id" | "rfi_manager_id" | "assignee_ids" | "distribution_user_ids"
  >,
): boolean {
  return (
    rfi.creator_id === user._id ||
    rfi.rfi_manager_id === user._id ||
    rfi.assignee_ids.includes(user._id) ||
    rfi.distribution_user_ids.includes(user._id)
  );
}

export function canViewRfi(
  user: RfiPermissionUser,
  rfi: RfiVisibilityTarget,
): boolean {
  if (user.role === "admin") return true;
  if (rfi.status === "draft" || rfi.status === "pending_manager_review") {
    return rfi.creator_id === user._id || rfi.rfi_manager_id === user._id;
  }
  if (user.role === "finance") return isInRfiAudience(user, rfi);
  return !rfi.is_private || isInRfiAudience(user, rfi);
}

export function canDeleteRfi(
  user: RfiPermissionUser,
  rfi: RfiPermissionTarget,
): boolean {
  return (
    rfi.status === "draft" &&
    (user.role === "admin" || rfi.creator_id === user._id)
  );
}

export function canEditRfi(
  user: RfiPermissionUser,
  rfi: RfiPermissionTarget,
): boolean {
  if (rfi.status === "draft") {
    return user.role === "admin" || rfi.creator_id === user._id;
  }
  if (rfi.status === "pending_manager_review") {
    return (
      user.role === "admin" ||
      rfi.creator_id === user._id ||
      (user.role === "user" && rfi.rfi_manager_id === user._id)
    );
  }
  return false;
}

export function nextRfiNumber(
  existingNumbers: readonly number[],
  reservedLastNumber?: number,
): number {
  const highestExisting = existingNumbers.reduce(
    (highest, number) => Math.max(highest, number),
    0,
  );
  return Math.max(highestExisting, reservedLastNumber ?? 0) + 1;
}
