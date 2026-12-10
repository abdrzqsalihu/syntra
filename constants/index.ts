// sidebarLinks.ts
export const sidebarLinks = [
  {
    icon: "Home", // Use identifier string
    route: "/dashboard",
    label: "Dashboard",
  },
  {
    icon: "CalendarClock",
    route: "/upcoming",
    label: "Upcoming",
  },
  {
    icon: "FolderOpen",
    route: "/previous",
    label: "Previous",
  },
  {
    icon: "Building2",
    route: "/workspaces",
    label: "Workspaces",
  },
  {
    icon: "Video",
    route: "/recordings",
    label: "Recordings",
  },
  {
    icon: "User",
    route: "/personal-room",
    label: "Personal Room",
  },
] as const;
