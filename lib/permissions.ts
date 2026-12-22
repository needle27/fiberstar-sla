import type { Role } from "./types";

export function canManageIncidents(role: Role) {
  return role === "PIC_AREA" || role === "LEADER_AREA" || role === "SUPER_ADMIN";
}

export function canDeleteTickets(role: Role) {
  return role === "LEADER_AREA" || role === "SUPER_ADMIN";
}

export function canManageTeams(role: Role) {
  return role === "PIC_AREA" || role === "LEADER_AREA" || role === "SUPER_ADMIN";
}

export function canManageUsers(role: Role) {
  return role === "LEADER_AREA" || role === "SUPER_ADMIN";
}

export function roleLabel(role: Role) {
  switch (role) {
    case "PIC_AREA": return "PIC Area";
    case "LEADER_AREA": return "Leader Area";
    case "SUPER_ADMIN": return "Superuser";
  }
}
