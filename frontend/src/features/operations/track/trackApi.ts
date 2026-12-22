// What we track (#202, parts 4 and 5): what "This week" shows, Who's keeping up, and achievements.
// backend/cardlot/routes/what_we_track.py, routes/todos.py (scoreboard) and routes/achievements.py.

import { deleteJson, getJson, postJson, putJson } from "../../../lib/apiClient";

export interface WeekReelSetting {
  /** Empty: every area of History but System. */
  areas: string[];
  days: number;
  choices: string[];
}

export function loadWeekReel(): Promise<WeekReelSetting> {
  return getJson<WeekReelSetting>("/api/what-we-track/week-reel");
}

export function saveWeekReel(areas: string[], days: number): Promise<WeekReelSetting> {
  return putJson<WeekReelSetting>("/api/what-we-track/week-reel", { areas, days });
}

export interface Score {
  owner: string;
  early: number;
  on_time: number;
  late: number;
  missed: number;
}

export function loadScoreboard(month: string): Promise<Score[]> {
  return getJson<Score[]>(`/api/tasks/scoreboard?month=${month}`);
}

export interface Achievement {
  id: number;
  name: string;
  step: string;
  step_words: string;
  target: number;
  per: "day" | "week" | "month";
}

export interface Progress {
  achievement_id: number;
  name: string;
  username: string;
  done: number;
  target: number;
  period: string;
}

export function loadAchievements(): Promise<Achievement[]> {
  return getJson<Achievement[]>("/api/achievements");
}

/** The steps History counts one by one, with their words. */
export function loadSteps(): Promise<Record<string, string>> {
  return getJson<Record<string, string>>("/api/achievements/steps");
}

export function loadProgress(): Promise<Progress[]> {
  return getJson<Progress[]>("/api/achievements/progress");
}

export function addAchievement(body: Omit<Achievement, "id" | "step_words">): Promise<Achievement> {
  return postJson<Achievement>("/api/achievements", body);
}

export function removeAchievement(id: number): Promise<{ removed: boolean }> {
  return deleteJson<{ removed: boolean }>(`/api/achievements/${id}`);
}
