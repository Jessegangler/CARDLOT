// The jobs suggested for every card show, the shop's own list (#517): backend/cardlot/routes/show_jobs.py.

import { getJson, putJson } from "../../lib/apiClient";

export interface ShowJob {
  id: number;
  job: string;
  /** Whose to-dos it goes on. "" is picked for each show. */
  owner: string;
  /** In days after the show; below zero is before it. */
  due_after: number;
}

/** One still being added has no number yet. */
export type ShowJobInput = Omit<ShowJob, "id"> & { id?: number };

const PATH = "/api/show-jobs";

export const loadShowJobs = () => getJson<ShowJob[]>(PATH);
export const saveShowJobs = (jobs: ShowJobInput[]) => putJson<ShowJob[]>(PATH, jobs);
