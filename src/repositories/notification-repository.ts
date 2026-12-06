import { db } from "@/lib/db";
import type { NotificationType } from "@prisma/client";

export interface CreateNotificationInput {
  userId: string;
  type: NotificationType;
  title: string;
  body?: string;
  link?: string;
}

export async function createNotification(input: CreateNotificationInput) {
  const created = await db.notification.create({ data: input });
  // Also push it to the member's installed apps. Fire-and-forget and inert unless FCM is configured (see src/lib/push/fcm.ts).
  void import("@/lib/push/fcm").then((m) => m.sendPushToUser(input.userId, { title: input.title, body: input.body, link: input.link }));
  return created;
}

export async function listNotifications(userId: string, page: number, pageSize: number) {
  const [items, total, unreadCount] = await Promise.all([
    db.notification.findMany({
      where: { userId },
      orderBy: { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    db.notification.count({ where: { userId } }),
    db.notification.count({ where: { userId, read: false } }),
  ]);
  return { items, total, page, pageSize, unreadCount };
}

export async function markNotificationRead(userId: string, notificationId: string) {
  return db.notification.updateMany({
    where: { id: notificationId, userId },
    data: { read: true },
  });
}
