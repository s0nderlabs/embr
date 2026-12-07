/// <reference types="vite/client" />
interface ImportMetaEnv {
  readonly VITE_EMBR_API_URL?: string;
  readonly VITE_EMBR_MOCK?: string;
}
declare module "allo-font";

/** The docs, read and rendered at build time by docs-plugin.ts from the markdown in docs/site. */
declare module "virtual:embr-docs" {
  export const pages: import("./docs/types").DocPage[];
  /** the groups, in their order */
  export const groups: string[];
}
