// Generated boxes are not Elements in page JS. Read the actual Chromium border
// quads without mutating the DOM. A pseudo with display:none has no box model.
export async function pseudoBounds(page, data) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    const { root } = await cdp.send('DOM.getDocument', { depth: -1 });
    const pathToKey = new Map(),
      paths = new Map();
    for (const [parent, children] of Object.entries(data.order)) {
      const counts = new Map(),
        base = paths.get(parent) ?? '';
      for (const key of children) {
        const tag = data.nodes[key].tag.toLowerCase();
        const i = (counts.get(tag) ?? 0) + 1;
        counts.set(tag, i);
        const path = base + '/' + tag + ':' + i;
        paths.set(key, path);
        pathToKey.set(path, key);
      }
    }
    const targets = [];
    function visit(parent, base) {
      const counts = new Map();
      for (const node of parent.children ?? []) {
        if (node.nodeType !== 1) continue;
        const tag = node.localName.toLowerCase(),
          i = (counts.get(tag) ?? 0) + 1;
        counts.set(tag, i);
        const path = base + '/' + tag + ':' + i,
          key = pathToKey.get(path);
        if (key)
          for (const pseudo of node.pseudoElements ?? []) {
            targets.push([key + '::' + pseudo.pseudoType, pseudo.nodeId]);
          }
        visit(node, path);
      }
    }
    visit(root, '');
    const entries = await Promise.all(
      targets.map(async ([key, nodeId]) => {
        try {
          const { model } = await cdp.send('DOM.getBoxModel', { nodeId });
          return [key, model.border];
        } catch (error) {
          if (!String(error.message).includes('Could not compute box model')) throw error;
          return [key, null];
        }
      }),
    );
    return Object.fromEntries(entries);
  } finally {
    await cdp.detach();
  }
}
