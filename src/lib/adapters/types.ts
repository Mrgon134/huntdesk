import type { LookupResult, PlatformId } from "../types";

export type AdapterContext = {
  url?: string;
  handle?: string;
  token?: string;
};

export type ProgramAdapter = {
  id: PlatformId;
  label: string;
  hosts: string[];
  detect: (url: string) => boolean;
  lookup: (ctx: AdapterContext) => Promise<LookupResult>;
};
