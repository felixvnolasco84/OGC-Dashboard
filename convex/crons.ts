import { cronJobs } from "convex/server";
import { internal } from "./_generated/api";

// New internal functions are absent from generated types until `convex dev` runs once.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const convexInternal = internal as any;

const crons = cronJobs();
crons.hourly("clean expired company upload tickets", { minuteUTC: 20 }, internal.workspaceFiles.purgeUploadTickets, {});
crons.hourly("clean unmatched WhatsApp receipts", { minuteUTC: 10 }, internal.whatsapp.cleanupReceipts, {});
crons.daily("reconcile income Excel uploads", { hourUTC: 9, minuteUTC: 30 }, internal.incomeImportHistory.cleanupUnattachedUploads, {});
crons.daily("reconcile initial budget uploads", { hourUTC: 9, minuteUTC: 0 }, internal.budgetCreationHistory.cleanup, {});

crons.interval(
  "scan due financial report subscriptions",
  { minutes: 5 },
  internal.reportes.scanDueSubscriptions,
);

crons.weekly(
  "create weekly organization minutes",
  { dayOfWeek: "monday", hourUTC: 12, minuteUTC: 0 },
  internal.tareas.generateWeeklyMinutes,
  {},
);

// 07:00 America/Mexico_City. Mexico City remains on UTC-6 year-round.
crons.daily(
  "send task due-date notifications",
  { hourUTC: 13, minuteUTC: 0 },
  convexInternal.taskNotifications.scanDueTaskNotifications,
  {},
);

// 07:05 America/Mexico_City.
crons.daily(
  "send rfi due-date notifications",
  { hourUTC: 13, minuteUTC: 5 },
  convexInternal.rfiNotifications.scanDueRfiNotifications,
  {},
);

export default crons;
