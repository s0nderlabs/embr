/*
  One page of the docs, as the build hands it to the app (docs-plugin.ts makes these from the
  markdown files in docs/site; nothing here is written by hand).
*/
export interface DocPage {
  slug: string;
  title: string;
  /** what the page is called in a list of pages (the sidebar, the dock, back and forward): `nav` in the file, else its title */
  nav: string;
  description: string;
  group: string;
  order: number;
  /** tutorial | how-to | explanation | reference | overview */
  type: string;
  /** the code the page describes, as repo paths */
  source: string[];
  /** the day its claims were last checked against the code (YYYY-MM-DD) */
  checked: string | null;
  /** the page, rendered */
  html: string;
  /** the page as written (frontmatter taken off), for "Copy page" */
  md: string;
  /** its sections (the h2 headings), for finding a page by what is in it */
  sections: { id: string; text: string }[];
}
