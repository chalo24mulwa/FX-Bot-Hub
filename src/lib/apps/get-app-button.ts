/** Pages where a floating download prompt doesn't belong: the staff back office and printable invoices. */
const HIDDEN_PREFIXES = ["/admin", "/invoices"];

export type AppButtonMode = "get" | "updates" | "hidden";

/**
 * What the floating "Get Our App" button does on this page, for this visitor.
 *  - "get": the normal button (links to the download page);
 *  - "updates": inside the Windows app — same page, worded as updates, so it never points at an installer you already run;
 *  - "hidden": back office / invoices, while a full-height panel is open, or inside the Android app.
 */
export function getAppButtonMode(input: { pathname: string | null | undefined; inApp: "android" | "windows" | null; overlayOpen: boolean }): AppButtonMode {
  const path = input.pathname ?? "";
  if (HIDDEN_PREFIXES.some((p) => path === p || path.startsWith(`${p}/`))) return "hidden";
  if (input.overlayOpen || input.inApp === "android") return "hidden";
  return input.inApp === "windows" ? "updates" : "get";
}
