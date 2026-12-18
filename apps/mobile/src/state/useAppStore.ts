import { create } from "zustand";
import type { Major } from "../lib/protocol";

export type ThemeChoice = "system" | "dark" | "light";
export type ActiveTab = "search" | "library" | "projects";

interface AppUiState {
  theme: ThemeChoice;
  activeTab: ActiveTab;
  activeProjectId: string | null;
  profileName: string | null;
  activeMajor: Major | null;
  temporaryOverride: Major | null;
  scopeGeneration: number;
  historyEnabled: boolean;
  privateSession: boolean;
  setTheme: (theme: ThemeChoice) => void;
  setActiveTab: (tab: ActiveTab) => void;
  setActiveScope: (major: Major, profileName?: string | null, projectId?: string | null) => void;
  setTemporaryOverride: (major: Major | null) => void;
  setHistoryEnabled: (enabled: boolean) => void;
  setPrivateSession: (privateMode: boolean) => void;
  bumpGeneration: () => number;
}

export const useAppStore = create<AppUiState>((set, get) => ({
  theme: "dark",
  activeTab: "search",
  activeProjectId: null,
  profileName: null,
  activeMajor: null,
  temporaryOverride: null,
  scopeGeneration: 1,
  historyEnabled: false,
  privateSession: false,

  setTheme: (theme) => set({ theme }),
  setActiveTab: (activeTab) => set({ activeTab }),

  setActiveScope: (major, profileName, projectId) =>
    set((state) => ({
      activeMajor: major,
      profileName: profileName === undefined ? state.profileName : profileName,
      activeProjectId: projectId === undefined ? state.activeProjectId : projectId,
      temporaryOverride: null,
      scopeGeneration: state.scopeGeneration + 1,
    })),

  setTemporaryOverride: (major) =>
    set((state) => ({
      temporaryOverride: major,
      scopeGeneration: state.scopeGeneration + 1,
    })),

  setHistoryEnabled: (historyEnabled) => set({ historyEnabled }),
  setPrivateSession: (privateSession) => set({ privateSession }),

  bumpGeneration: () => {
    const next = get().scopeGeneration + 1;
    set({ scopeGeneration: next });
    return next;
  },
}));
