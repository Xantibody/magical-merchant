import { t } from "./i18n";

export interface DeviceContext {
  battery?: number;
  is_charging?: boolean;
  network_type?: "WiFi" | "Ethernet" | "Mobile" | "Offline";
  location?: { latitude: number; longitude: number };
  os: string;
  os_version?: string;
  arch: string;
  hostname?: string;
  locale?: string;
  /**
   * Which entry point wrote this (`app` / `cli` / `mcp` / `widget`). In the JSON at
   * the end of the line it is a one-character key: against a body of a few dozen
   * characters per entry, spelling it `"source"` stops the line being readable
   * Markdown. Lines written before the entry points named themselves do not have it.
   */
  s?: string;
}

export interface ParsedEntry {
  time: string;
  text: string;
  context: DeviceContext | null;
}

export function parseScrawlEntry(raw: string): ParsedEntry {
  const timeMatch = raw.match(/^- \[(?<time>\d{2}:\d{2}:\d{2})\] /u);
  if (!timeMatch) {
    return { time: "", text: raw, context: null };
  }

  const time = timeMatch.groups?.time ?? "";
  const rest = raw.slice(timeMatch[0].length);

  const lastBrace = rest.lastIndexOf(" {");
  if (lastBrace !== -1) {
    const jsonCandidate = rest.slice(lastBrace + 1);
    try {
      const parsed = JSON.parse(jsonCandidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        const context = Object.keys(parsed).length > 0 ? (parsed as DeviceContext) : null;
        return { time, text: rest.slice(0, lastBrace), context };
      }
    } catch {
      // Not valid JSON, treat entire rest as text
    }
  }

  return { time, text: rest, context: null };
}

/**
 * The display name of the connection. What the record holds is a raw value such as
 * `WiFi`; this is the rewording that reads well.
 */
export function networkLabel(type: string): string {
  const labels = t().meta;
  switch (type) {
    case "WiFi": {
      return labels.wifi;
    }
    case "Ethernet": {
      return labels.ethernet;
    }
    case "Mobile": {
      return labels.mobile;
    }
    case "Offline": {
      return labels.offline;
    }
    default: {
      return type;
    }
  }
}

/**
 * The display name of the tool that wrote the entry. What the record holds is a raw
 * value such as `widget`; this is the rewording that reads well. An unknown value is
 * shown as it is: an older build must not flatten to "unknown" a record written by a
 * build whose vocabulary has grown.
 */
export function sourceLabel(source: string): string {
  const labels = t().meta;
  switch (source) {
    case "app": {
      return labels.sourceApp;
    }
    case "cli": {
      return labels.sourceCli;
    }
    case "mcp": {
      return labels.sourceMcp;
    }
    case "widget": {
      return labels.sourceWidget;
    }
    case "import": {
      return labels.sourceImport;
    }
    default: {
      return source;
    }
  }
}
