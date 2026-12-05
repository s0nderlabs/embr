// Plain timestamped logging to stdout (journald on the keeper host). Never pass secrets here.
export function log(msg: string, extra?: unknown) {
  const ts = new Date().toISOString();
  if (extra === undefined) console.log(`${ts} ${msg}`);
  else console.log(`${ts} ${msg} ${JSON.stringify(extra)}`);
}

export function warn(msg: string, extra?: unknown) {
  const ts = new Date().toISOString();
  if (extra === undefined) console.error(`${ts} WARN ${msg}`);
  else console.error(`${ts} WARN ${msg} ${JSON.stringify(extra)}`);
}
