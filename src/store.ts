import { reactive } from "vue";

export type ConnStatus = "offline" | "connecting" | "online" | "error";

export interface SessionMeta {
  id: string;
  name: string;
  host: string;
  port: number;
  user: string;
}

export interface SessionGroup {
  name: string;
  sessions: SessionMeta[];
}

export interface TransferTask {
  id: string;
  name: string;
  dir: "up" | "down";
  target: string;
  size: number;
  transferred: number;
  speed: number;
  status: "running" | "done" | "failed" | "paused";
}

export interface RemoteEntry {
  name: string;
  dir: boolean;
  size: number;
  mtime: string;
  perm: string;
}

export const store = reactive({
  groups: [
    {
      name: "生产环境",
      sessions: [
        { id: "web-server-01", name: "web-server-01", host: "10.0.0.11", port: 22, user: "root" },
        { id: "web-server-02", name: "web-server-02", host: "10.0.0.12", port: 22, user: "root" },
        { id: "db-master", name: "db-master", host: "10.0.0.21", port: 22, user: "admin" },
        { id: "cache-01", name: "cache-01", host: "10.0.0.31", port: 22, user: "root" },
      ],
    },
    {
      name: "测试环境",
      sessions: [
        { id: "test-web-01", name: "test-web-01", host: "10.1.0.11", port: 22, user: "dev" },
        { id: "test-db-01", name: "test-db-01", host: "10.1.0.21", port: 22, user: "dev" },
      ],
    },
  ] as SessionGroup[],

  tabs: [
    { id: "web-server-01", name: "web-server-01", status: "online" as ConnStatus },
    { id: "db-master", name: "db-master", status: "offline" as ConnStatus },
  ],

  activeId: "web-server-01",
  activeTab: "web-server-01",

  conn: {
    status: "offline" as ConnStatus,
    sessionId: "" as string,
    latency: 0,
    encoding: "UTF-8",
    term: "xterm-256color",
    message: "",
  },

  sftp: {
    localPath: "D:/projects/coreLink",
    remotePath: "/var/www/html",
    entries: [
      { name: "www", dir: true, size: 0, mtime: "2026-12-01 10:12", perm: "drwxr-xr-x" },
      { name: "logs", dir: true, size: 0, mtime: "2026-12-06 22:31", perm: "drwxr-xr-x" },
      { name: "index.html", dir: false, size: 2412, mtime: "2026-12-05 09:18", perm: "-rw-r--r--" },
      { name: "app.js", dir: false, size: 128734, mtime: "2026-12-05 09:18", perm: "-rw-r--r--" },
      { name: "style.css", dir: false, size: 18240, mtime: "2026-12-04 17:02", perm: "-rw-r--r--" },
      { name: "nginx.conf", dir: false, size: 3120, mtime: "2026-11-28 11:45", perm: "-rw-r--r--" },
      { name: "README.md", dir: false, size: 1180, mtime: "2026-11-20 08:30", perm: "-rw-r--r--" },
    ] as RemoteEntry[],
  },

  transfers: [
    { id: "t1", name: "app.tar.gz", dir: "down", target: "/var/tmp", size: 268435456, transferred: 118000000, speed: 1887437, status: "running" },
    { id: "t2", name: "nginx.conf", dir: "up", target: "/etc/nginx", size: 3120, transferred: 1248, speed: 65536, status: "running" },
    { id: "t3", name: "backup-1206.zip", dir: "down", target: "/var/backups", size: 1048576, transferred: 1048576, speed: 0, status: "done" },
  ] as TransferTask[],
});

export function selectSession(id: string) {
  store.activeId = id;
  store.activeTab = id;
}

export function openTab(s: SessionMeta) {
  if (!store.tabs.find((t) => t.id === s.id)) {
    store.tabs.push({ id: s.id, name: s.name, status: "offline" });
  }
  store.activeTab = s.id;
  store.activeId = s.id;
}

export function closeTab(id: string) {
  const i = store.tabs.findIndex((t) => t.id === id);
  if (i < 0) return;
  store.tabs.splice(i, 1);
  if (store.activeTab === id) {
    store.activeTab = store.tabs[Math.max(0, i - 1)]?.id ?? "";
  }
}

export function fmtSize(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 * 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${(n / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

export function fmtSpeed(n: number): string {
  return `${fmtSize(n)}/s`;
}
