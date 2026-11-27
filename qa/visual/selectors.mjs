export function selectors(data) {
  const parents = new Map(),
    indices = new Map(),
    counts = new Map(),
    paths = new Map();
  const classes = (key) => data.nodes[key].cls.split(/\s+/).filter((c) => /^[a-zA-Z_-][\w-]*$/.test(c));
  for (const key of Object.keys(data.nodes))
    for (const c of classes(key)) counts.set(c, (counts.get(c) ?? 0) + 1);
  for (const [parent, children] of Object.entries(data.order)) {
    const byTag = new Map();
    for (const key of children) {
      const { tag } = data.nodes[key],
        index = (byTag.get(tag) ?? 0) + 1;
      byTag.set(tag, index);
      parents.set(key, parent);
      indices.set(key, index);
    }
  }
  for (const [key, node] of Object.entries(data.nodes)) {
    const unique = classes(key).find((c) => counts.get(c) === 1);
    const parent = paths.get(parents.get(key));
    const local = node.tag + ':nth-of-type(' + indices.get(key) + ')';
    paths.set(key, unique ? '.' + unique : parent ? parent + ' > ' + local : local);
  }
  return paths;
}
