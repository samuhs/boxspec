/** Adds an entry to one of several lists, and starts the list with it if there is none. */
export function append<Entry>(lists: Map<string, Entry[]>, key: string, entry: Entry) {
  const list = lists.get(key);
  if (list) list.push(entry);
  else lists.set(key, [entry]);
}
