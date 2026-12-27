import type { LinkTaskThreadInput, TaskActor, TaskView } from "@duckbot/domain";
import { TaskBoard, type TaskOwner } from "@duckbot/harness";
import { botStub, listBots } from "./bots";
import { channelStub, findChannel } from "./surfaces";

/**
 * M7 Kanban for the signed-in User: one `TaskBoard` over every Bot's `BotAgent`. Bot and Channel
 * ids come from D1 rows scoped to `userId` (DO Safety); the URL only names a Task id or a slug.
 */
export function taskBoard(userId: string): TaskBoard {
  return new TaskBoard({
    bots: async () => (await listBots(userId)).map((b) => ({ id: b.id, slug: b.slug, name: b.name })),
    owner: async (botId) => (await botStub(userId, botId)) as unknown as TaskOwner,
    taskReady: async (channelId, input) => {
      await (await channelStub(userId, channelId)).taskReady(input);
    },
  });
}

export const USER_ACTOR: TaskActor = { kind: "user" };

/**
 * Link a Task to a Channel Thread for discussion. Without `threadId` a new Thread opens with the
 * Task card; with it, the card goes into that Thread.
 */
export async function linkTaskThread(userId: string, taskId: string, input: LinkTaskThreadInput): Promise<TaskView> {
  const board = taskBoard(userId);
  const { task, bot } = await board.find(taskId);
  // A Task has one Thread: a retry after a lost answer returns it.
  if (task.thread && !input.threadId) return task;
  const channel = await findChannel(userId, input.channel);
  const { threadId } = await (
    await channelStub(userId, channel.id)
  ).linkTask({
    title: task.title,
    taskId: task.id,
    bot: bot.slug,
    ...(input.threadId ? { threadId: input.threadId } : {}),
    ...(input.idempotencyKey ? { idempotencyKey: input.idempotencyKey } : {}),
  });
  return board.linkThread(taskId, { channelId: channel.id, channelSlug: channel.slug, threadId });
}
