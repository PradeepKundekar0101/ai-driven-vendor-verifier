import { userClient } from "./supabase";
import type { AlertLevel } from "./types";

export type Alert = {
  id: string; read: boolean; created_at: string; vendor: { id: string; name: string; is_sample: boolean };
  change: { level: AlertLevel; title: string; before: string | null; after: string | null; source_url: string | null };
};
const PAGE = 100;

export async function unreadCount(userId: string): Promise<number> {
  const { count } = await (await userClient()).from("notifications").select("id", { count: "exact", head: true }).not("read_by", "cs", `{${userId}}`);
  return count ?? 0;
}
export async function loadAlerts(userId: string): Promise<{ alerts: Alert[]; unread: number }> {
  const { data, error } = await (await userClient()).from("notifications")
    .select("id, read_by, created_at, vendor:vendors(id, name, is_sample), change:changes(level, title, before, after, source_url)").order("created_at", { ascending: false }).limit(PAGE);
  if (error) throw error;
  return { unread: await unreadCount(userId), alerts: data.map(({ read_by, ...n }) => ({ ...(n as unknown as Omit<Alert, "read">), read: read_by.includes(userId) })) };
}
