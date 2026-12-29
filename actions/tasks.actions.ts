"use server";

import { currentUser } from "@clerk/nextjs/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

import { createNotificationFor } from "@/lib/notify";
import { upsertUserFromClerk } from "@/lib/clerk-sync";
import { db } from "@/lib/db";
import { tasks, users, workspaceMembers } from "@/lib/db/schema";
import { canManageOthers, MeetingAccessError, requireMeetingContext, requireMeetingReadContext } from "@/lib/meeting-continuity-access";

export type ActionResult<T> = { ok: true; data: T } | { ok: false; error: "invalid_input" | "not_found" | "internal_error" };

function err(error: "invalid_input" | "not_found" | "internal_error"): { ok: false; error: typeof error } {
  return { ok: false, error };
}

function fromCaught(e: unknown) {
  if (e instanceof MeetingAccessError) return err("not_found");
  console.error(e);
  return err("internal_error");
}

async function requireUser() {
  const u = await currentUser();
  if (!u) throw new Error("You need to be signed in");
  await upsertUserFromClerk(db, u);
  return u;
}

const createTaskInput = z.object({
  meetingId: z.string().min(1),
  title: z.string().trim().min(1).max(200),
  assigneeId: z.string().optional(),
  dueAt: z.string().optional(),
});

export async function createTask(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const parsed = createTaskInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { meetingId, title, assigneeId, dueAt } = parsed.data;

    const { meeting } = await requireMeetingContext(db, meetingId, user.id);
    // Personal meetings have personal tasks: workspace-less, always the creator's own.
    if (!meeting.workspaceId && assigneeId && assigneeId !== user.id) return err("invalid_input");

    if (assigneeId && meeting.workspaceId) {
      const [assigneeMembership] = await db
        .select()
        .from(workspaceMembers)
        .where(and(eq(workspaceMembers.workspaceId, meeting.workspaceId), eq(workspaceMembers.userId, assigneeId)));
      if (!assigneeMembership) return err("invalid_input");
    }

    const [row] = await db
      .insert(tasks)
      .values({
        workspaceId: meeting.workspaceId,
        meetingId,
        title,
        assigneeId: meeting.workspaceId ? (assigneeId ?? null) : user.id,
        dueAt: dueAt ? new Date(dueAt) : null,
        createdBy: user.id,
      })
      .returning({ id: tasks.id });

    if (assigneeId && assigneeId !== user.id) {
      await createNotificationFor(assigneeId, "task_assigned", { taskId: row.id, title, meetingId, workspaceId: meeting.workspaceId });
    }

    return { ok: true, data: { id: row.id } };
  } catch (e) {
    return fromCaught(e);
  }
}

const updateTaskStatusInput = z.object({ taskId: z.string().min(1), status: z.enum(["open", "done"]) });

export async function updateTaskStatus(input: unknown): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const parsed = updateTaskStatusInput.safeParse(input);
    if (!parsed.success) return err("invalid_input");
    const { taskId, status } = parsed.data;

    const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
    if (!task || !task.meetingId) return err("not_found");

    const { role } = await requireMeetingContext(db, task.meetingId, user.id);
    const isAssigneeOrCreator = task.assigneeId === user.id || task.createdBy === user.id;
    if (!isAssigneeOrCreator && !canManageOthers(role)) return err("not_found");

    await db
      .update(tasks)
      .set({ status, completedAt: status === "done" ? new Date() : null })
      .where(eq(tasks.id, taskId));

    // Tell whoever created it when someone else closes or reopens it.
    if (task.createdBy !== user.id && task.status !== status) {
      await createNotificationFor(task.createdBy, "task_updated", { taskId, title: task.title, status, meetingId: task.meetingId, workspaceId: task.workspaceId });
    }

    return { ok: true, data: { id: taskId } };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function deleteTask(taskId: string): Promise<ActionResult<{ id: string }>> {
  try {
    const user = await requireUser();
    const [task] = await db.select().from(tasks).where(eq(tasks.id, taskId));
    if (!task || !task.meetingId) return err("not_found");

    // Same bar as elsewhere: the task's creator, or a workspace owner/admin
    // (or the creator of a personal meeting) acting on someone else's task.
    // Being the *assignee* is not enough to delete it -- that's a narrower
    // permission (updateTaskStatus) than removing the task outright.
    const { role } = await requireMeetingContext(db, task.meetingId, user.id);
    if (task.createdBy !== user.id && !canManageOthers(role)) return err("not_found");

    await db.delete(tasks).where(eq(tasks.id, taskId));
    return { ok: true, data: { id: taskId } };
  } catch (e) {
    return fromCaught(e);
  }
}

export async function listMeetingTasks(meetingId: string): Promise<
  ActionResult<{ id: string; title: string; status: "open" | "done"; assigneeName: string | null; dueAt: Date | null; authorId: string }[]>
> {
  try {
    const user = await requireUser();
    await requireMeetingReadContext(db, meetingId, user.id);

    const rows = await db
      .select({
        id: tasks.id,
        title: tasks.title,
        status: tasks.status,
        dueAt: tasks.dueAt,
        assigneeName: users.name,
        authorId: tasks.createdBy,
      })
      .from(tasks)
      .leftJoin(users, eq(users.id, tasks.assigneeId))
      .where(eq(tasks.meetingId, meetingId));

    return { ok: true, data: rows };
  } catch (e) {
    return fromCaught(e);
  }
}
