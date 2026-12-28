import type { Incident, Team } from "./types";
import { parseLog } from "./rfoAnalysis";
import { badge, countdown, fmtWIB, fmtWIBFull } from "./sla";
import { activeTeams, splitTeamCodes, teamLabel } from "./teams";

export type MonitorUpdate = { at: number | null; text: string };

export type MonitoredTicket = {
  incident: Incident;
  update: MonitorUpdate | null;
};

export type TeamMonitorGroup = {
  code: string;
  label: string;
  members: string;
  status: "progress" | "idle";
  tickets: MonitoredTicket[];
  held: MonitoredTicket[];
};

export type TeamMonitoring = {
  groups: TeamMonitorGroup[];
  total: number;
  progress: number;
  idle: number;
};

function latestUpdate(i: Incident): MonitorUpdate | null {
  const entries = parseLog(i);
  for (let k = entries.length - 1; k >= 0; k--) {
    if (entries[k].msg.trim()) return { at: entries[k].at, text: entries[k].msg.trim() };
  }
  const raw = [...(i.actionItems ?? [])].reverse().find((item) => String(item).trim());
  return raw ? { at: null, text: String(raw).trim() } : null;
}

export function buildTeamMonitoring(incidents: Incident[], teams: Team[]): TeamMonitoring {
  const groups = new Map<string, TeamMonitorGroup>();

  for (const team of activeTeams(teams)) {
    const code = team.code.trim();
    const key = code.toLowerCase();
    if (!code || groups.has(key)) continue;
    groups.set(key, {
      code,
      label: teamLabel(team),
      members: (team.members ?? "").trim(),
      status: "idle",
      tickets: [],
      held: [],
    });
  }

  for (const incident of incidents) {
    if (incident.isResolved || incident.isArchived) continue;
    const codes = splitTeamCodes(incident.tim);
    if (!codes.length) continue;
    const monitored: MonitoredTicket = { incident, update: latestUpdate(incident) };
    const isHeld = incident.isPaused || incident.restoredAt != null;

    for (const code of codes) {
      const key = code.toLowerCase();
      let group = groups.get(key);
      if (!group) {
        group = { code, label: code, members: "", status: "idle", tickets: [], held: [] };
        groups.set(key, group);
      }
      if (isHeld) group.held.push(monitored);
      else group.tickets.push(monitored);
    }
  }

  const list = [...groups.values()].map((group) => {
    group.tickets.sort((a, b) => a.incident.openedAt - b.incident.openedAt);
    group.held.sort((a, b) => a.incident.openedAt - b.incident.openedAt);
    return { ...group, status: group.tickets.length > 0 ? "progress" as const : "idle" as const };
  }).sort((a, b) => {
    if (a.status !== b.status) return a.status === "progress" ? -1 : 1;
    if (a.status === "progress" && a.tickets.length && b.tickets.length) {
      const opened = a.tickets[0].incident.openedAt - b.tickets[0].incident.openedAt;
      if (opened !== 0) return opened;
    }
    return a.label.localeCompare(b.label);
  });

  const progress = list.filter((group) => group.status === "progress").length;
  return { groups: list, total: list.length, progress, idle: list.length - progress };
}

function teamHeading(group: TeamMonitorGroup) {
  const label = group.label.trim();
  return label && label.toLowerCase() !== group.code.toLowerCase() ? `${label} (${group.code})` : group.code;
}

function ticketLink(i: Incident) {
  return i.title && i.title !== "-" ? i.title : i.location !== "-" ? i.location : i.device !== "-" ? i.device : "Link belum tercatat";
}

function ticketTechnical(i: Incident) {
  return [i.device, i.portPon].filter((v) => v && v !== "-").join(" / ");
}

function ticketLines(ticket: MonitoredTicket, now: number) {
  const i = ticket.incident;
  const lines = [`   • TT ${i.ticket} · ${ticketLink(i)}`];
  const technical = ticketTechnical(i);
  if (technical) lines.push(`     Link: ${technical}`);
  lines.push(`     Status: ${badge(i, now)} | Sisa: ${countdown(i, now)}`);
  if (ticket.update) {
    const when = ticket.update.at ? fmtWIB(ticket.update.at) : "";
    lines.push(`     Update: ${when ? `${when} — ` : ""}${ticket.update.text}`);
  }
  return lines;
}

/** Ringkasan monitoring siap kirim ke WhatsApp (hanya memuat tim pada data yang diberikan). */
export function buildTeamMonitoringWA(data: TeamMonitoring, now: number): string {
  const progressGroups = data.groups.filter((group) => group.status === "progress");
  const idleGroups = data.groups.filter((group) => group.status === "idle");
  const lines = [
    "*MONITORING TIM — TRIDENT JKT*",
    `Diperbarui: ${fmtWIBFull(now)}`,
    `Tim: ${data.total} | Progress: ${data.progress} | Idle: ${data.idle}`,
    "",
    `*PROGRESS (${progressGroups.length} tim)*`,
  ];

  if (!progressGroups.length) {
    lines.push("Tidak ada tim yang sedang progress.");
  } else {
    progressGroups.forEach((group, index) => {
      lines.push(`${index + 1}. *${teamHeading(group)}* — ${group.tickets.length} TT`);
      for (const ticket of group.tickets) lines.push(...ticketLines(ticket, now));
      if (group.held.length) {
        lines.push(`   Tertahan: ${group.held.length} TT`);
        for (const ticket of group.held) {
          lines.push(`   • TT ${ticket.incident.ticket} · ${badge(ticket.incident, now)} — ${ticketLink(ticket.incident)}`);
        }
      }
    });
  }

  lines.push("", `*IDLE (${idleGroups.length} tim)*`);
  if (!idleGroups.length) {
    lines.push("Tidak ada tim idle.");
  } else {
    for (const group of idleGroups) {
      const held = group.held.length
        ? ` — tertahan: ${group.held.map((ticket) => `TT ${ticket.incident.ticket} (${badge(ticket.incident, now)})`).join(", ")}`
        : "";
      lines.push(`• ${teamHeading(group)}${held}`);
    }
  }

  return lines.join("\n");
}
