// Bridge to the Rust side. When run in a normal browser (npm run dev without
// Tauri) the functions degrade gracefully so the viewer can still be used.

import type { ColumnFormat } from "./columnCopy";

export interface Settings {
  shortcut: string;
  theme: "auto" | "light" | "dark";
  fontSize: number;
  wrap: boolean;
  lineNumbers: boolean;
  format: boolean;
  sqlDialect: string;
  sqlKeywordCase: "preserve" | "upper" | "lower";
  indent: number;
  editorPath: string;
  autostart: boolean;
  autoUpdate: boolean;
  /** Side panel (tree view) shown when the content supports it. */
  panel: boolean;
  panelWidth: number;
  /** Selecting a tree node scrolls the code view to its line. */
  panelSync: boolean;
  /** SQL from sp_executesql / EF Core logs is shown with the parameters substituted. */
  inlineSqlParams: boolean;
  /** Keep a history of recent contents (history.json). */
  history: boolean;
  /** CSV table view: the first row is the header. */
  csvHeader: boolean;
  /** "Copy column" in the table view: last used format and options. */
  columnFormat: ColumnFormat;
  columnUnique: boolean;
  columnSkipEmpty: boolean;
  /** Files and the clipboard shortcut open in a new tab (false: replace the current one). */
  newTab: boolean;
  /** App shortcuts the user changed: action id -> combo ("" = none). See keymap.ts. */
  keys: Record<string, string>;
  /** Use the native window frame instead of DocView's own title bar. */
  systemTitleBar: boolean;
}

export const DEFAULT_SETTINGS: Settings = {
  shortcut: "Super+Alt+V",
  theme: "auto",
  fontSize: 13.5,
  wrap: false,
  lineNumbers: true,
  format: true,
  sqlDialect: "transactsql",
  sqlKeywordCase: "preserve",
  indent: 2,
  editorPath: "",
  autostart: false,
  autoUpdate: true,
  panel: true,
  panelWidth: 430,
  panelSync: true,
  inlineSqlParams: true,
  history: true,
  csvHeader: true,
  columnFormat: "lines",
  columnUnique: false,
  columnSkipEmpty: false,
  newTab: true,
  keys: {},
  systemTitleBar: false,
};

export interface Content {
  text: string;
  name?: string;
  path?: string;
  truncated?: boolean;
  /** HTML version of clipboard text, when there is one (used to find pasted tables). */
  html?: string;
}

export const isTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(cmd, args);
}

export async function loadSettings(): Promise<Settings> {
  if (!isTauri) {
    try {
      return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem("docview.settings") ?? "{}") };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }
  return { ...DEFAULT_SETTINGS, ...(await invoke<Partial<Settings>>("get_settings")) };
}

/** Saves settings; rejects with a message if e.g. the shortcut cannot be registered. */
export async function saveSettings(s: Settings): Promise<void> {
  if (!isTauri) {
    try { localStorage.setItem("docview.settings", JSON.stringify(s)); } catch { /* ignore */ }
    return;
  }
  await invoke("save_settings", { settings: s });
  const autostart = await import("@tauri-apps/plugin-autostart");
  const enabled = await autostart.isEnabled();
  if (s.autostart && !enabled) await autostart.enable();
  if (!s.autostart && enabled) await autostart.disable();
}

/** Content waiting from the backend (clipboard via shortcut, file from argv, …). */
export async function takePending(): Promise<Content | null> {
  if (!isTauri) return null;
  return invoke<Content | null>("take_pending");
}

export async function onPending(cb: () => void): Promise<void> {
  if (!isTauri) return;
  const { listen } = await import("@tauri-apps/api/event");
  await listen("content-pending", cb);
}

export async function onMenu(cb: (action: string) => void): Promise<void> {
  if (!isTauri) return;
  const { listen } = await import("@tauri-apps/api/event");
  await listen<string>("menu", (e) => cb(e.payload));
}

export async function readFile(path: string): Promise<Content> {
  return invoke<Content>("read_file", { path });
}

export async function pickFile(): Promise<string | null> {
  if (!isTauri) return null;
  const { open } = await import("@tauri-apps/plugin-dialog");
  const res = await open({ multiple: false, directory: false });
  return typeof res === "string" ? res : null;
}

/** Asks where to save; null when cancelled. */
export async function pickSavePath(
  defaultPath: string,
  filters: { name: string; extensions: string[] }[],
): Promise<string | null> {
  const { save } = await import("@tauri-apps/plugin-dialog");
  return save({ defaultPath, filters });
}

/** Writes text to a file (UTF-8). */
export async function writeFile(path: string, text: string): Promise<void> {
  return invoke("write_file", { path, text });
}

/** Browser fallback: offers the text as a download. */
export function downloadText(name: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: "text/plain;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** `cb` gets dropped files; `hover` is called with true while files are dragged over the window. */
export async function onFileDrop(cb: (path: string) => void, hover: (over: boolean) => void = () => {}): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWebview } = await import("@tauri-apps/api/webview");
  await getCurrentWebview().onDragDropEvent((e) => {
    const t = e.payload.type;
    hover(t === "enter" || t === "over");
    if (t === "drop" && e.payload.paths.length) cb(e.payload.paths[0]);
  });
}

// ------------------------------------------------------------------ window (custom title bar)

async function currentWindow() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}

export async function minimizeWindow(): Promise<void> {
  if (isTauri) await (await currentWindow()).minimize();
}

export async function toggleMaximizeWindow(): Promise<void> {
  if (isTauri) await (await currentWindow()).toggleMaximize();
}

/** Closes the window (the app keeps running in the tray). */
export async function closeWindow(): Promise<void> {
  if (isTauri) await (await currentWindow()).close();
}

export async function isMaximized(): Promise<boolean> {
  return isTauri ? (await currentWindow()).isMaximized() : false;
}

export async function onWindowResized(cb: () => void): Promise<void> {
  if (isTauri) await (await currentWindow()).onResized(cb);
}

/** Native window frame on/off (the "Use system title bar" setting). */
export async function setDecorations(on: boolean): Promise<void> {
  if (isTauri) await (await currentWindow()).setDecorations(on);
}

const HISTORY_KEY = "docview.history";

/** The stored history (unvalidated JSON; see history.ts). */
export async function loadHistory(): Promise<unknown> {
  if (!isTauri) {
    try {
      return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "[]");
    } catch {
      return [];
    }
  }
  return invoke("load_history");
}

/** Stores the history; an empty list removes it. */
export async function saveHistory(history: unknown[]): Promise<void> {
  if (!isTauri) {
    try {
      if (history.length) localStorage.setItem(HISTORY_KEY, JSON.stringify(history));
      else localStorage.removeItem(HISTORY_KEY);
    } catch { /* storage full or unavailable */ }
    return;
  }
  await invoke("save_history", { history });
}

export async function readClipboard(): Promise<string> {
  if (isTauri) {
    const { readText } = await import("@tauri-apps/plugin-clipboard-manager");
    return (await readText()) ?? "";
  }
  return navigator.clipboard.readText();
}

/** HTML on the clipboard (e.g. a table copied from a web page), or null. */
export async function readClipboardHtml(): Promise<string | null> {
  if (isTauri) return invoke<string | null>("read_clipboard_html").catch(() => null);
  try {
    for (const item of await navigator.clipboard.read()) {
      if (item.types.includes("text/html")) return await (await item.getType("text/html")).text();
    }
  } catch { /* not allowed or not supported */ }
  return null;
}

export async function writeClipboard(text: string): Promise<void> {
  if (isTauri) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    return writeText(text);
  }
  return navigator.clipboard.writeText(text);
}

/** Puts HTML and a plain-text alternative on the clipboard (for pasting with colours). */
export async function writeClipboardHtml(html: string, text: string): Promise<void> {
  if (isTauri) {
    const { writeHtml } = await import("@tauri-apps/plugin-clipboard-manager");
    return writeHtml(html, text);
  }
  await navigator.clipboard.write([
    new ClipboardItem({
      "text/html": new Blob([html], { type: "text/html" }),
      "text/plain": new Blob([text], { type: "text/plain" }),
    }),
  ]);
}

export async function openInEditor(text: string, ext: string, path?: string): Promise<void> {
  return invoke("open_in_editor", { text, ext, path: path ?? null });
}

/** Opens an http(s)/mailto link in the default browser / mail client. */
export async function openUrl(url: string): Promise<void> {
  if (!isTauri) {
    window.open(url, "_blank", "noopener");
    return;
  }
  return invoke("open_url", { url });
}

export async function hideWindow(): Promise<void> {
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().hide();
}

export async function setTitle(title: string): Promise<void> {
  document.title = title;
  if (!isTauri) return;
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  await getCurrentWindow().setTitle(title);
}

/** Error message if the global shortcut could not be registered, else null. */
export async function shortcutStatus(): Promise<string | null> {
  if (!isTauri) return null;
  return invoke<string | null>("shortcut_status");
}
